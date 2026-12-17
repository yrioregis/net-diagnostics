import { currentSignal } from '../cancel';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { performance } from 'node:perf_hooks';
import { isIP } from 'node:net';
import iconv from 'iconv-lite';

const execFileAsync = promisify(execFile);

export type ConnectivityStatus =
  | 'NORMAL'
  | 'ATENCAO'
  | 'CRITICO'
  | 'INCONCLUSIVO';

export interface ConnectivityTargetResult {
  target: string;
  type: 'GOOGLE' | 'CLOUDFLARE' | 'DESTINO_INFORMADO';
  success: boolean;
  status: ConnectivityStatus;
  packetsSent: number;
  packetsReceived: number;
  packetsLost: number;
  lossPercentage: number;
  latencyMin: number | null;
  latencyMax: number | null;
  latencyAverage: number | null;
  responseTimeMs: number | null;
  error: string | null;
  rawOutput: string;
}

export interface ExternalConnectivityResult {
  success: boolean;
  status: ConnectivityStatus;
  command: string;
  executedAt: string;
  packets: number;
  timeoutMs: number;
  results: ConnectivityTargetResult[];
  evaluation: string;
}

const PUBLIC_TARGETS = [
  {
    target: '8.8.8.8',
    type: 'GOOGLE' as const
  },
  {
    target: '1.1.1.1',
    type: 'CLOUDFLARE' as const
  }
];

function normalizeTarget(value: string): string {
  const input = value.trim();

  if (!input) {
    throw new Error('Informe um destino para o teste de conectividade.');
  }

  let hostname = input;

  if (input.includes('://')) {
    try {
      hostname = new URL(input).hostname;
    } catch {
      throw new Error('O destino informado é inválido.');
    }
  }

  hostname = hostname.replace(/^\[|\]$/g, '');

  if (isIP(hostname) !== 0) {
    return hostname;
  }

  if (
    hostname.length > 253 ||
    !/^(?=.{1,253}$)(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,63}$/.test(hostname)
  ) {
    throw new Error('O domínio informado é inválido.');
  }

  return hostname;
}

function classifyTarget(
  packetsReceived: number,
  lossPercentage: number,
  latencyAverage: number | null
): {
  status: ConnectivityStatus;
  error: string | null;
} {
  if (packetsReceived === 0) {
    return {
      status: 'INCONCLUSIVO',
      error: 'Nenhuma resposta ICMP recebida. O destino pode bloquear ou limitar ping.'
    };
  }

  if (
    lossPercentage > 20 ||
    (latencyAverage !== null && latencyAverage > 500)
  ) {
    return {
      status: 'CRITICO',
      error: 'Foram identificadas perda elevada de pacotes ou latência muito alta.'
    };
  }

  if (
    lossPercentage > 5 ||
    (latencyAverage !== null && latencyAverage > 200)
  ) {
    return {
      status: 'ATENCAO',
      error: 'A conectividade foi estabelecida, mas apresentou perda de pacotes ou latência elevada.'
    };
  }

  return {
    status: 'NORMAL',
    error: null
  };
}

async function testTarget(
  target: string,
  type: ConnectivityTargetResult['type'],
  packets: number,
  timeoutMs: number
): Promise<ConnectivityTargetResult> {
  const command = `ping -n ${packets} -w ${timeoutMs} ${target}`;
  const start = performance.now();

  let rawOutput = '';

  try {
    const { stdout } = await execFileAsync(
      'ping.exe',
      ['-n', String(packets), '-w', String(timeoutMs), target],
      {
        encoding: 'buffer',
        timeout: packets * timeoutMs + 15000,
        windowsHide: true,
      signal: currentSignal(),
        maxBuffer: 1024 * 1024
      }
    );

    rawOutput = iconv.decode(stdout, 'cp850');
  } catch (error) {
    currentSignal()?.throwIfAborted();
    const output = error as { stdout?: Buffer };

    if (output.stdout?.length) {
      rawOutput = iconv.decode(output.stdout, 'cp850');
    } else {
      return {
        target,
        type,
        success: false,
        status: 'INCONCLUSIVO',
        packetsSent: 0,
        packetsReceived: 0,
        packetsLost: 0,
        lossPercentage: 0,
        latencyMin: null,
        latencyMax: null,
        latencyAverage: null,
        responseTimeMs: Number((performance.now() - start).toFixed(2)),
        error: error instanceof Error ? error.message : 'Erro ao executar ping.',
        rawOutput: ''
      };
    }
  }

  const packetMatch = rawOutput.match(
    /(?:Enviados|Sent)\s*=\s*(\d+)[\s\S]*?(?:Recebidos|Received)\s*=\s*(\d+)[\s\S]*?(?:Perdidos|Lost)\s*=\s*(\d+)/i
  );

  if (!packetMatch) {
    return {
      target,
      type,
      success: false,
      status: 'INCONCLUSIVO',
      packetsSent: 0,
      packetsReceived: 0,
      packetsLost: 0,
      lossPercentage: 0,
      latencyMin: null,
      latencyMax: null,
      latencyAverage: null,
      responseTimeMs: Number((performance.now() - start).toFixed(2)),
      error: 'Não foi possível interpretar as estatísticas do ping.',
      rawOutput
    };
  }

  const packetsSent = Number(packetMatch[1]);
  const packetsReceived = Number(packetMatch[2]);
  const packetsLost = Number(packetMatch[3]);

  const lossPercentage = packetsSent > 0
    ? (packetsLost / packetsSent) * 100
    : 0;

  const latencyMatch = rawOutput.match(
    /(?:Mínimo|Minimum)\s*=\s*(\d+)ms[\s\S]*?(?:Máximo|Maximum)\s*=\s*(\d+)ms[\s\S]*?(?:Média|Average)\s*=\s*(\d+)ms/i
  );

  const latencyMin = latencyMatch ? Number(latencyMatch[1]) : null;
  const latencyMax = latencyMatch ? Number(latencyMatch[2]) : null;
  const latencyAverage = latencyMatch ? Number(latencyMatch[3]) : null;

  const classification = classifyTarget(
    packetsReceived,
    lossPercentage,
    latencyAverage
  );

  return {
    target,
    type,
    success: true,
    status: classification.status,
    packetsSent,
    packetsReceived,
    packetsLost,
    lossPercentage,
    latencyMin,
    latencyMax,
    latencyAverage,
    responseTimeMs: Number((performance.now() - start).toFixed(2)),
    error: classification.error,
    rawOutput
  };
}

function classifyOverall(
  results: ConnectivityTargetResult[]
): {
  status: ConnectivityStatus;
  evaluation: string;
} {
  const publicResults = results.filter(
    result => result.type !== 'DESTINO_INFORMADO'
  );

  const reachable = publicResults.filter(
    result => result.packetsReceived > 0
  );

  if (reachable.length === 0) {
    return {
      status: 'INCONCLUSIVO',
      evaluation:
        'Nenhum dos destinos públicos respondeu ao ping. Não é possível concluir que a internet esteja indisponível, pois os destinos podem bloquear ICMP. Verifique as etapas TCP e HTTP/SSL.'
    };
  }

  if (reachable.some(result => result.status === 'CRITICO')) {
    return {
      status: 'CRITICO',
      evaluation:
        'A conectividade externa foi estabelecida, mas foram identificados indicadores críticos de perda de pacotes ou latência.'
    };
  }

  if (reachable.some(result => result.status === 'ATENCAO')) {
    return {
      status: 'ATENCAO',
      evaluation:
        'A conectividade externa foi estabelecida, mas apresentou perda de pacotes ou latência acima dos limites definidos.'
    };
  }

  return {
    status: 'NORMAL',
    evaluation:
      'Pelo menos um destino público respondeu normalmente, sem perda de pacotes ou latência elevada. Destinos sem resposta ICMP permanecem inconclusivos.'
  };
}

export async function testExternalConnectivity(
  targetInput: string,
  packets = 20,
  timeoutMs = 1000
): Promise<ExternalConnectivityResult> {
  if (!Number.isInteger(packets) || packets < 1 || packets > 100) {
    throw new Error('A quantidade de pacotes deve estar entre 1 e 100.');
  }

  if (!Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 10000) {
    throw new Error('O timeout deve estar entre 100 e 10000 ms.');
  }

  const target = normalizeTarget(targetInput);

  const targets = [
    ...PUBLIC_TARGETS,
    {
      target,
      type: 'DESTINO_INFORMADO' as const
    }
  ];

  const results: ConnectivityTargetResult[] = [];

  for (const item of targets) {
    const result = await testTarget(
      item.target,
      item.type,
      packets,
      timeoutMs
    );

    results.push(result);
  }

  const classification = classifyOverall(results);

  return {
    success: results.some(result => result.packetsReceived > 0),
    status: classification.status,
    command: `ping -n ${packets} -w ${timeoutMs} <destinos>`,
    executedAt: new Date().toISOString(),
    packets,
    timeoutMs,
    results,
    evaluation: classification.evaluation
  };
}
