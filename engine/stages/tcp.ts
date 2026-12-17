import { currentSignal } from '../cancel';
import { createConnection, type Socket } from 'node:net';
import { isIP } from 'node:net';
import { performance } from 'node:perf_hooks';

export type TcpStatus =
  | 'NORMAL'
  | 'ATENCAO'
  | 'CRITICO'
  | 'INCONCLUSIVO';

export interface TcpPortResult {
  host: string;
  port: number;
  success: boolean;
  status: TcpStatus;
  connected: boolean;
  responseTimeMs: number | null;
  errorCode: string | null;
  error: string | null;
}

export interface TcpTargetResult {
  target: string;
  type: 'GOOGLE' | 'CLOUDFLARE' | 'DESTINO_INFORMADO';
  results: TcpPortResult[];
  openPorts: number;
  refusedPorts: number;
  timeoutPorts: number;
  status: TcpStatus;
}

export interface TcpConnectivityResult {
  success: boolean;
  status: TcpStatus;
  command: string;
  executedAt: string;
  ports: number[];
  timeoutMs: number;
  results: TcpTargetResult[];
  evaluation: string;
}

const PUBLIC_TARGETS = [
  { target: '8.8.8.8', type: 'GOOGLE' as const },
  { target: '1.1.1.1', type: 'CLOUDFLARE' as const }
];

function normalizeTarget(input: string): string {
  const value = input.trim();

  if (!value) {
    throw new Error('O destino não foi informado.');
  }

  let target = value;

  if (/^https?:\/\//i.test(value)) {
    target = new URL(value).hostname;
  }

  target = target.replace(/^\[|\]$/g, '');

  if (isIP(target)) {
    return target;
  }

  if (
    target.length > 253 ||
    !/^(?=.{1,253}$)(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,63}$/.test(target)
  ) {
    throw new Error(`Destino inválido: ${input}`);
  }

  return target;
}

function classifyError(code: string | null): TcpStatus {
  if (!code) {
    return 'INCONCLUSIVO';
  }

  if (
    [
      'ENETUNREACH',
      'EHOSTUNREACH',
      'ENETDOWN',
      'EADDRNOTAVAIL'
    ].includes(code)
  ) {
    return 'CRITICO';
  }

  if (code === 'ECONNREFUSED') {
    return 'ATENCAO';
  }

  if (
    [
      'ETIMEDOUT',
      'EAI_AGAIN',
      'ENOTFOUND',
      'ECONNRESET'
    ].includes(code)
  ) {
    return 'INCONCLUSIVO';
  }

  return 'INCONCLUSIVO';
}

function testTcpPort(
  host: string,
  port: number,
  timeoutMs: number
): Promise<TcpPortResult> {
  const signal = currentSignal();
  signal?.throwIfAborted();

  return new Promise((resolve, reject) => {
    const start = performance.now();
    let settled = false;

    let socket: Socket;

    const finish = (result: TcpPortResult) => {
      if (settled) return;

      settled = true;
      signal?.removeEventListener('abort', abort);
      socket.destroy();
      resolve(result);
    };

    const abort = () => {
      settled = true;
      socket.destroy();
      reject(signal?.reason);
    };

    socket = createConnection({
      host,
      port
    });

    signal?.addEventListener('abort', abort, { once: true });
    socket.setTimeout(timeoutMs);

    socket.once('connect', () => {
      const responseTimeMs = Number(
        (performance.now() - start).toFixed(2)
      );

      finish({
        host,
        port,
        success: true,
        status: 'NORMAL',
        connected: true,
        responseTimeMs,
        errorCode: null,
        error: null
      });
    });

    socket.once('timeout', () => {
      finish({
        host,
        port,
        success: false,
        status: 'INCONCLUSIVO',
        connected: false,
        responseTimeMs: null,
        errorCode: 'ETIMEDOUT',
        error: `Timeout após ${timeoutMs} ms.`
      });
    });

    socket.once('error', error => {
      const errorCode = (error as NodeJS.ErrnoException).code ?? null;

      finish({
        host,
        port,
        success: false,
        status: classifyError(errorCode),
        connected: false,
        responseTimeMs: null,
        errorCode,
        error: error.message
      });
    });
  });
}

function classifyTarget(
  results: TcpPortResult[]
): TcpStatus {
  if (results.some(result => result.connected)) {
    return 'NORMAL';
  }

  if (results.some(result => result.status === 'CRITICO')) {
    return 'CRITICO';
  }

  if (results.some(result => result.status === 'ATENCAO')) {
    return 'ATENCAO';
  }

  return 'INCONCLUSIVO';
}

function classifyOverall(
  results: TcpTargetResult[]
): {
  status: TcpStatus;
  evaluation: string;
} {
  const publicResults = results.filter(
    result => result.type !== 'DESTINO_INFORMADO'
  );

  const connectedCount = publicResults.filter(
    result => result.openPorts > 0
  ).length;

  if (connectedCount === publicResults.length) {
    return {
      status: 'NORMAL',
      evaluation:
        'As conexões TCP com os dois destinos públicos foram estabelecidas na porta testada. A conectividade TCP externa está funcional.'
    };
  }

  if (connectedCount > 0) {
    return {
      status: 'ATENCAO',
      evaluation:
        'Pelo menos um destino público aceitou conexão TCP, mas outro não. Verifique possíveis restrições de rede, firewall ou disponibilidade do destino.'
    };
  }

  if (
    publicResults.some(result =>
      result.results.some(port => port.status === 'CRITICO')
    )
  ) {
    return {
      status: 'CRITICO',
      evaluation:
        'Foram identificados erros explícitos de conectividade ou roteamento nos testes TCP. Verifique a rede local, gateway e regras de firewall.'
    };
  }

  if (
    publicResults.some(result =>
      result.results.some(port => port.status === 'ATENCAO')
    )
  ) {
    return {
      status: 'ATENCAO',
      evaluation:
        'Os destinos responderam recusando a conexão TCP. Isso pode indicar que a porta testada não está disponível, sem comprovar uma falha geral de rede.'
    };
  }

  return {
    status: 'INCONCLUSIVO',
    evaluation:
      'Nenhuma conexão TCP foi estabelecida. Os resultados podem decorrer de filtragem de firewall, timeout ou falha de resolução DNS. Não é possível concluir isoladamente que a internet esteja indisponível.'
  };
}

export async function testTcpConnectivity(
  targetInput: string,
  ports: number[] = [443],
  timeoutMs = 5000
): Promise<TcpConnectivityResult> {
  if (!Array.isArray(ports) || ports.length === 0) {
    throw new Error('Informe pelo menos uma porta TCP.');
  }

  if (
    ports.some(
      port =>
        !Number.isInteger(port) ||
        port < 1 ||
        port > 65535
    )
  ) {
    throw new Error('As portas devem estar entre 1 e 65535.');
  }

  if (new Set(ports).size !== ports.length) {
    throw new Error('Não informe portas repetidas.');
  }

  if (
    !Number.isInteger(timeoutMs) ||
    timeoutMs < 100 ||
    timeoutMs > 30000
  ) {
    throw new Error('O timeout deve estar entre 100 e 30000 ms.');
  }

  const target = normalizeTarget(targetInput);

  const targets = [
    ...PUBLIC_TARGETS,
    {
      target,
      type: 'DESTINO_INFORMADO' as const
    }
  ];

  const results: TcpTargetResult[] = [];

  // Execução sequencial por destino e porta.
  for (const item of targets) {
    const portResults: TcpPortResult[] = [];

    for (const port of ports) {
      portResults.push(
        await testTcpPort(item.target, port, timeoutMs)
      );
    }

    results.push({
      target: item.target,
      type: item.type,
      results: portResults,
      openPorts: portResults.filter(result => result.connected).length,
      refusedPorts: portResults.filter(
        result => result.errorCode === 'ECONNREFUSED'
      ).length,
      timeoutPorts: portResults.filter(
        result => result.errorCode === 'ETIMEDOUT'
      ).length,
      status: classifyTarget(portResults)
    });
  }

  const overall = classifyOverall(results);

  return {
    success: results.some(
      result => result.openPorts > 0
    ),
    status: overall.status,
    command: `TCP connect <destino>:<porta>`,
    executedAt: new Date().toISOString(),
    ports,
    timeoutMs,
    results,
    evaluation: overall.evaluation
  };
}
