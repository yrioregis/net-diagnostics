import { currentSignal } from '../cancel';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { performance } from 'node:perf_hooks';
import { isIP } from 'node:net';
import iconv from 'iconv-lite';

const execFileAsync = promisify(execFile);

export type TracerouteStatus =
  | 'NORMAL'
  | 'ATENCAO'
  | 'INCONCLUSIVO';

export interface TracerouteHop {
  hop: number;
  address: string | null;
  responseTimes: Array<number | null>;
  averageResponseTime: number | null;
  responded: boolean;
  rawOutput: string;
}

export interface TracerouteTargetResult {
  target: string;
  resolvedAddress: string | null;
  type: 'GOOGLE' | 'CLOUDFLARE' | 'DESTINO_INFORMADO';
  executionSuccess: boolean;
  destinationReached: boolean;
  status: TracerouteStatus;
  totalHops: number;
  respondingHops: number;
  timedOutHops: number;
  hops: TracerouteHop[];
  durationMs: number;
  error: string | null;
  rawOutput: string;
}

export interface TracerouteResult {
  success: boolean;
  status: TracerouteStatus;
  command: string;
  executedAt: string;
  maxHops: number;
  timeoutPerHopMs: number;
  results: TracerouteTargetResult[];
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

function parseResponseTime(value: string): number | null {
  const normalized = value.trim().toLowerCase();

  if (normalized === '*' || !normalized) {
    return null;
  }

  if (normalized.startsWith('<')) {
    return 0.5;
  }

  const match = normalized.match(/(\d+(?:[.,]\d+)?)/);

  if (!match) {
    return null;
  }

  return Number(match[1].replace(',', '.'));
}

function parseHopLine(line: string): TracerouteHop | null {
  const match = line.match(/^\s*(\d+)\s+(.*)$/);

  if (!match) {
    return null;
  }

  const hopNumber = Number(match[1]);
  const content = match[2].trim();

  // Captura até três medições: número ms, <1 ms ou *.
  const timeMatches = [
    ...content.matchAll(/(<\s*\d+\s*ms|\d+\s*ms|\*)/gi)
  ].slice(0, 3);

  if (timeMatches.length === 0) {
    return null;
  }

  const responseTimes = timeMatches.map(match =>
    parseResponseTime(match[0].replace(/\s+/g, ' '))
  );

  const lastMatch = timeMatches[timeMatches.length - 1];
  const remaining = content
    .slice((lastMatch.index ?? 0) + lastMatch[0].length)
    .trim();

  const addressMatch =
    remaining.match(/\[([^\]]+)\]/) ||
    remaining.match(/(?:\d{1,3}\.){3}\d{1,3}/) ||
    remaining.match(/[0-9a-f]{0,4}:[0-9a-f:]+/i);

  const address = addressMatch
    ? addressMatch[1] || addressMatch[0]
    : null;

  const validTimes = responseTimes.filter(
    (time): time is number => time !== null
  );

  const averageResponseTime = validTimes.length
    ? Number(
        (
          validTimes.reduce((sum, time) => sum + time, 0) /
          validTimes.length
        ).toFixed(2)
      )
    : null;

  return {
    hop: hopNumber,
    address,
    responseTimes,
    averageResponseTime,
    responded: validTimes.length > 0,
    rawOutput: line.trim()
  };
}

function extractResolvedAddress(output: string): string | null {
  const match = output.match(
    /(?:Rastreando a rota para|Tracing route to)\s+.*?\[([^\]]+)\]/i
  );

  return match?.[1] ?? null;
}

function classifyResult(
  destinationReached: boolean,
  respondingHops: number
): TracerouteStatus {
  if (destinationReached) {
    return 'NORMAL';
  }

  if (respondingHops > 0) {
    return 'ATENCAO';
  }

  return 'INCONCLUSIVO';
}

async function traceTarget(
  targetInput: string,
  type: TracerouteTargetResult['type'],
  maxHops: number,
  timeoutPerHopMs: number
): Promise<TracerouteTargetResult> {
  const target = normalizeTarget(targetInput);

  const args = [
    '-d',
    '-h', String(maxHops),
    '-w', String(timeoutPerHopMs),
    target
  ];

  const command = `tracert ${args.join(' ')}`;
  const start = performance.now();

  let rawOutput = '';
  let executionSuccess = true;
  let errorMessage: string | null = null;

  try {
    const result = await execFileAsync('tracert.exe', args, {
      windowsHide: true,
      signal: currentSignal(),
      timeout: maxHops * timeoutPerHopMs * 3 + 15000,
      maxBuffer: 2 * 1024 * 1024,
      encoding: 'buffer'
    });

    rawOutput = iconv.decode(
      result.stdout as unknown as Buffer,
      'cp850'
    );

    if (result.stderr) {
      rawOutput += '\n' + iconv.decode(
        result.stderr as unknown as Buffer,
        'cp850'
      );
    }
  } catch (error: unknown) {
    currentSignal()?.throwIfAborted();
    const execError = error as Error & {
      stdout?: Buffer | string;
      stderr?: Buffer | string;
    };

    executionSuccess = false;
    errorMessage = execError.message;

    if (execError.stdout) {
      rawOutput = Buffer.isBuffer(execError.stdout)
        ? iconv.decode(execError.stdout, 'cp850')
        : execError.stdout;
    }

    if (execError.stderr) {
      const stderr = Buffer.isBuffer(execError.stderr)
        ? iconv.decode(execError.stderr, 'cp850')
        : execError.stderr;

      rawOutput += '\n' + stderr;
    }
  }

  const hops = rawOutput
    .split(/\r?\n/)
    .map(parseHopLine)
    .filter((hop): hop is TracerouteHop => hop !== null);

  const resolvedAddress = extractResolvedAddress(rawOutput);

  const respondingHops = hops.filter(hop => hop.responded).length;
  const timedOutHops = hops.filter(hop => !hop.responded).length;

  const destinationReached =
    hops.some(hop =>
      hop.address?.toLowerCase() === target.toLowerCase() ||
      (
        resolvedAddress !== null &&
        hop.address?.toLowerCase() === resolvedAddress.toLowerCase()
      )
    ) ||
    /Rastreamento conclu[ií]do|Trace complete/i.test(rawOutput);

  const status = classifyResult(
    destinationReached,
    respondingHops
  );

  return {
    target,
    resolvedAddress,
    type,
    executionSuccess,
    destinationReached,
    status,
    totalHops: hops.length,
    respondingHops,
    timedOutHops,
    hops,
    durationMs: Number((performance.now() - start).toFixed(2)),
    error: errorMessage,
    rawOutput
  };
}

function classifyOverall(
  results: TracerouteTargetResult[]
): {
  status: TracerouteStatus;
  evaluation: string;
} {
  const publicResults = results.filter(
    result => result.type !== 'DESTINO_INFORMADO'
  );

  const reachedCount = publicResults.filter(
    result => result.destinationReached
  ).length;

  const partialCount = publicResults.filter(
    result => !result.destinationReached && result.respondingHops > 0
  ).length;

  if (reachedCount === publicResults.length) {
    return {
      status: 'NORMAL',
      evaluation:
        'Os destinos públicos foram alcançados. O rastreamento não identificou interrupção até os destinos testados.'
    };
  }

  if (reachedCount > 0) {
    return {
      status: 'ATENCAO',
      evaluation:
        'Pelo menos um destino público foi alcançado, mas outro apresentou rota incompleta. Verifique possíveis filtros ICMP ou restrições em saltos intermediários.'
    };
  }

  if (partialCount > 0) {
    return {
      status: 'ATENCAO',
      evaluation:
        'Foram identificados saltos intermediários respondendo, mas os destinos públicos não foram alcançados. Isso não comprova uma falha de conectividade; correlacione com os testes TCP e HTTP.'
    };
  }

  return {
    status: 'INCONCLUSIVO',
    evaluation:
      'Nenhum salto respondeu aos testes ICMP. O rastreamento não permite concluir se existe falha de rota, pois os dispositivos podem bloquear ou limitar essas respostas.'
  };
}

export async function testTraceroute(
  targetInput: string,
  maxHops = 30,
  timeoutPerHopMs = 1000
): Promise<TracerouteResult> {
  if (
    !Number.isInteger(maxHops) ||
    maxHops < 1 ||
    maxHops > 64
  ) {
    throw new Error('A quantidade de saltos deve estar entre 1 e 64.');
  }

  if (
    !Number.isInteger(timeoutPerHopMs) ||
    timeoutPerHopMs < 100 ||
    timeoutPerHopMs > 10000
  ) {
    throw new Error('O timeout por salto deve estar entre 100 e 10000 ms.');
  }

  const target = normalizeTarget(targetInput);

  const targets = [
    ...PUBLIC_TARGETS,
    {
      target,
      type: 'DESTINO_INFORMADO' as const
    }
  ];

  const results: TracerouteTargetResult[] = [];

  // Execução sequencial para evitar sobrecarga e facilitar a leitura.
  for (const item of targets) {
    results.push(
      await traceTarget(
        item.target,
        item.type,
        maxHops,
        timeoutPerHopMs
      )
    );
  }

  const overall = classifyOverall(results);

  return {
    success: results.some(result => result.executionSuccess),
    status: overall.status,
    command: `tracert -d -h ${maxHops} -w ${timeoutPerHopMs} <destino>`,
    executedAt: new Date().toISOString(),
    maxHops,
    timeoutPerHopMs,
    results,
    evaluation: overall.evaluation
  };
}
