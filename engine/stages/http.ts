import { currentSignal } from '../cancel';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { performance } from 'node:perf_hooks';
import { isIP } from 'node:net';

const execFileAsync = promisify(execFile);

export type HttpStatus =
  | 'NORMAL'
  | 'ATENCAO'
  | 'CRITICO'
  | 'INCONCLUSIVO';

export interface HttpDiagnosticResult {
  success: boolean;
  status: HttpStatus;
  originalTarget: string;
  requestedUrl: string;
  effectiveUrl: string | null;
  httpStatusCode: number | null;
  remoteIp: string | null;
  dnsTimeMs: number | null;
  tcpTimeMs: number | null;
  tlsTimeMs: number | null;
  ttfbMs: number | null;
  totalTimeMs: number | null;
  sslApplicable: boolean;
  sslVerified: boolean | null;
  sslVerifyResult: number | null;
  redirectCount: number | null;
  curlExitCode: number | null;
  error: string | null;
  evaluation: string;
  rawOutput: string;
}

export interface HttpDiagnosticResponse {
  success: boolean;
  status: HttpStatus;
  command: string;
  executedAt: string;
  timeoutMs: number;
  result: HttpDiagnosticResult;
  evaluation: string;
}

const WRITE_OUT_MARKER = '__NETDIAGNOSTICS_METRICS__';

function normalizeUrl(input: string): string {
  const value = input.trim();

  if (!value) {
    throw new Error('O destino não foi informado.');
  }

  const url = /^https?:\/\//i.test(value)
    ? new URL(value)
    : new URL(`https://${value}`);

  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new Error('Somente destinos HTTP e HTTPS são permitidos.');
  }

  if (!url.hostname || url.username || url.password) {
    throw new Error('URL inválida ou contendo credenciais.');
  }

  if (url.hostname.length > 253) {
    throw new Error('Hostname inválido.');
  }

  if (
    isIP(url.hostname) === 0 &&
    !/^(?=.{1,253}$)(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,63}$/.test(url.hostname)
  ) {
    throw new Error('Hostname inválido.');
  }

  return url.toString();
}

function parseMetric(value: string | undefined): number | null {
  if (!value || !value.trim()) {
    return null;
  }

  const parsed = Number(value);

  if (!Number.isFinite(parsed) || parsed < 0) {
    return null;
  }

  return Number((parsed * 1000).toFixed(2));
}

function parseInteger(value: string | undefined): number | null {
  if (!value || !/^\d+$/.test(value.trim())) {
    return null;
  }

  return Number(value);
}

function parseMetrics(output: string): Record<string, string> {
  const markerIndex = output.lastIndexOf(WRITE_OUT_MARKER);

  if (markerIndex === -1) {
    return {};
  }

  const metricsText = output
    .slice(markerIndex + WRITE_OUT_MARKER.length)
    .trim();

  return Object.fromEntries(
    metricsText
      .split('|')
      .map(item => {
        const separator = item.indexOf('=');

        if (separator === -1) {
          return ['', ''];
        }

        return [
          item.slice(0, separator),
          item.slice(separator + 1)
        ];
      })
      .filter(([key]) => Boolean(key))
  );
}

function classifyHttpResult(
  httpCode: number | null,
  sslApplicable: boolean,
  sslVerified: boolean | null,
  curlExitCode: number | null
): { status: HttpStatus; evaluation: string } {
  if (sslApplicable && sslVerified === false) {
    return {
      status: 'CRITICO',
      evaluation:
        'A conexão HTTPS não passou na validação do certificado TLS. Verifique validade, cadeia de confiança, hostname e data do sistema.'
    };
  }

  if (httpCode === null || httpCode === 0) {
    if (curlExitCode === 28) {
      return {
        status: 'ATENCAO',
        evaluation:
          'A requisição excedeu o tempo limite sem obter uma resposta HTTP. Verifique latência, disponibilidade e possíveis bloqueios.'
      };
    }

    return {
      status: 'CRITICO',
      evaluation:
        'Não foi obtida resposta HTTP. Verifique DNS, conexão TCP, firewall, proxy e disponibilidade do serviço.'
    };
  }

  if (httpCode >= 200 && httpCode < 400) {
    return {
      status: 'NORMAL',
      evaluation:
        `O servidor respondeu com HTTP ${httpCode}. A comunicação HTTP foi estabelecida com sucesso.`
    };
  }

  if (httpCode >= 400 && httpCode < 500) {
    return {
      status: 'ATENCAO',
      evaluation:
        `O servidor respondeu com HTTP ${httpCode}. A conectividade foi estabelecida, mas o acesso ao recurso foi recusado ou não está disponível.`
    };
  }

  if (httpCode >= 500) {
    return {
      status: 'ATENCAO',
      evaluation:
        `O servidor respondeu com HTTP ${httpCode}. A conectividade foi estabelecida, mas o serviço retornou erro interno ou indisponibilidade.`
    };
  }

  return {
    status: 'INCONCLUSIVO',
    evaluation:
      'A resposta recebida não permitiu classificar a comunicação HTTP.'
  };
}

export async function testHttpDiagnostic(
  targetInput: string,
  timeoutMs = 15000
): Promise<HttpDiagnosticResponse> {
  if (
    !Number.isInteger(timeoutMs) ||
    timeoutMs < 1000 ||
    timeoutMs > 120000
  ) {
    throw new Error('O timeout deve estar entre 1000 e 120000 ms.');
  }

  const requestedUrl = normalizeUrl(targetInput);
  const sslApplicable = requestedUrl.startsWith('https://');

  const format = [
    WRITE_OUT_MARKER,
    'http_code=%{http_code}',
    'time_namelookup=%{time_namelookup}',
    'time_connect=%{time_connect}',
    'time_appconnect=%{time_appconnect}',
    'time_starttransfer=%{time_starttransfer}',
    'time_total=%{time_total}',
    'remote_ip=%{remote_ip}',
    'url_effective=%{url_effective}',
    'ssl_verify_result=%{ssl_verify_result}',
    'num_redirects=%{num_redirects}'
  ].join('|');

  const args = [
    '--silent',
    '--show-error',
    '--location',
    '--max-redirs', '10',
    '--connect-timeout', String(Math.min(timeoutMs, 10000) / 1000),
    '--max-time', String(timeoutMs / 1000),
    '--output', 'NUL',
    '--write-out', format,
    requestedUrl
  ];

  const command = `curl.exe ${args
    .map(arg => `"${arg.replace(/"/g, '\\"')}"`)
    .join(' ')}`;

  const start = performance.now();

  let stdout = '';
  let stderr = '';
  let curlExitCode = 0;

  try {
    const response = await execFileAsync('curl.exe', args, {
      windowsHide: true,
      signal: currentSignal(),
      timeout: timeoutMs + 5000,
      maxBuffer: 1024 * 1024,
      encoding: 'utf8'
    });

    stdout = response.stdout;
    stderr = response.stderr;
  } catch (error: unknown) {
    currentSignal()?.throwIfAborted();
    const curlError = error as Error & {
      code?: number | string;
      stdout?: string | Buffer;
      stderr?: string | Buffer;
    };

    curlExitCode =
      typeof curlError.code === 'number'
        ? curlError.code
        : 1;

    stdout = curlError.stdout?.toString() ?? '';
    stderr = curlError.stderr?.toString() ?? curlError.message;
  }

  const durationMs = performance.now() - start;
  const metrics = parseMetrics(stdout);

  const httpStatusCode = parseInteger(metrics.http_code);
  const sslVerifyResult = parseInteger(metrics.ssl_verify_result);

  const appConnectTime = Number(metrics.time_appconnect);

  const sslVerified = !sslApplicable || sslVerifyResult === null
    ? null
    : sslVerifyResult !== 0
      ? false
      : appConnectTime > 0
        ? true
        : null;

  const classification = classifyHttpResult(
    httpStatusCode,
    sslApplicable,
    sslVerified,
    curlExitCode
  );

  const result: HttpDiagnosticResult = {
    success: httpStatusCode !== null && httpStatusCode > 0,
    status: classification.status,
    originalTarget: targetInput,
    requestedUrl,
    effectiveUrl: metrics.url_effective || null,
    httpStatusCode,
    remoteIp: metrics.remote_ip || null,
    dnsTimeMs: parseMetric(metrics.time_namelookup),
    tcpTimeMs: (() => {
      const dns = Number(metrics.time_namelookup);
      const connect = Number(metrics.time_connect);

      return Number.isFinite(dns) &&
        Number.isFinite(connect) &&
        connect >= dns
        ? Number(((connect - dns) * 1000).toFixed(2))
        : null;
    })(),
    tlsTimeMs: sslApplicable
      ? (() => {
          const connect = Number(metrics.time_connect);
          const appConnect = Number(metrics.time_appconnect);

          return Number.isFinite(connect) &&
            Number.isFinite(appConnect) &&
            appConnect >= connect
            ? Number(((appConnect - connect) * 1000).toFixed(2))
            : null;
        })()
      : null,
    ttfbMs: parseMetric(metrics.time_starttransfer),
    totalTimeMs: parseMetric(metrics.time_total),
    sslApplicable,
    sslVerified,
    sslVerifyResult,
    redirectCount: parseInteger(metrics.num_redirects),
    curlExitCode,
    error: stderr.trim() || null,
    evaluation: classification.evaluation,
    rawOutput: stdout + (stderr ? `\n${stderr}` : '')
  };

  return {
    success: result.success,
    status: result.status,
    command,
    executedAt: new Date().toISOString(),
    timeoutMs,
    result,
    evaluation: result.evaluation
  };
}
