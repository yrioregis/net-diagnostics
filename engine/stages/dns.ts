import { currentSignal } from '../cancel';
import { Resolver } from 'node:dns/promises';
import { isIP } from 'node:net';
import { performance } from 'node:perf_hooks';

export type DnsStatus =
  | 'NORMAL'
  | 'ATENCAO'
  | 'CRITICO'
  | 'INCONCLUSIVO'
  | 'NAO_APLICAVEL';

export interface DnsServerResult {
  server: string;
  type: 'CONFIGURADO' | 'GOOGLE' | 'CLOUDFLARE';
  success: boolean;
  resolvedAddresses: string[];
  responseTimeMs: number | null;
  error: string | null;
}

export interface DnsConnectivityResult {
  success: boolean;
  status: DnsStatus;
  domain: string;
  command: string;
  executedAt: string;
  results: DnsServerResult[];
  evaluation: string;
}

const PUBLIC_DNS = [
  {
    server: '8.8.8.8',
    type: 'GOOGLE' as const
  },
  {
    server: '1.1.1.1',
    type: 'CLOUDFLARE' as const
  }
];

function normalizeDomain(value: string): string {
  const input = value.trim();

  if (!input) {
    throw new Error('Informe um domínio para realizar o teste DNS.');
  }

  let hostname: string;

  try {
    const url = input.includes('://')
      ? new URL(input)
      : new URL(`https://${input}`);

    hostname = url.hostname;
  } catch {
    throw new Error('O domínio informado é inválido.');
  }

  if (!hostname || isIP(hostname) !== 0) {
    throw new Error(
      'O teste DNS exige um nome de domínio, não um endereço IP.'
    );
  }

  if (
    hostname.length > 253 ||
    !/^(?=.{1,253}$)(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,63}$/.test(hostname)
  ) {
    throw new Error('O nome de domínio informado não é válido.');
  }

  return hostname;
}

async function queryDnsServer(
  domain: string,
  server: string,
  type: DnsServerResult['type']
): Promise<DnsServerResult> {
  const resolver = new Resolver({
    timeout: 3000,
    tries: 1
  });

  const signal = currentSignal();
  signal?.throwIfAborted();
  const abort = () => resolver.cancel();
  signal?.addEventListener('abort', abort, { once: true });

  resolver.setServers([server]);
  const start = performance.now();

  try {
    const addresses = await resolver.resolve4(domain);

    return {
      server,
      type,
      success: addresses.length > 0,
      resolvedAddresses: addresses,
      responseTimeMs: Number(
        (performance.now() - start).toFixed(2)
      ),
      error: addresses.length > 0
        ? null
        : 'Nenhum endereço IPv4 foi retornado.'
    };
  } catch (error) {
    const dnsError = error as NodeJS.ErrnoException;

    return {
      server,
      type,
      success: false,
      resolvedAddresses: [],
      responseTimeMs: Number(
        (performance.now() - start).toFixed(2)
      ),
      error: dnsError.code ?? dnsError.message
    };
  } finally {
    signal?.removeEventListener('abort', abort);
    resolver.cancel();
  }
}

function classifyDnsResults(
  results: DnsServerResult[]
): { status: DnsStatus; evaluation: string } {
  const configured = results.filter(
    result => result.type === 'CONFIGURADO'
  );

  const publicResults = results.filter(
    result => result.type !== 'CONFIGURADO'
  );

  const configuredSuccess = configured.some(
    result => result.success
  );

  const publicSuccess = publicResults.some(
    result => result.success
  );

  const anySuccess = results.some(result => result.success);

  if (configuredSuccess && publicSuccess) {
    return {
      status: 'NORMAL',
      evaluation:
        'A resolução DNS está funcionando no servidor configurado e nos servidores públicos consultados.'
    };
  }

  if (configuredSuccess || publicSuccess) {
    return {
      status: 'ATENCAO',
      evaluation: configuredSuccess
        ? 'O DNS configurado respondeu, mas pelo menos um dos servidores públicos não conseguiu resolver o domínio.'
        : 'Os servidores DNS públicos responderam, mas o DNS configurado na interface não conseguiu resolver o domínio.'
    };
  }

  if (!anySuccess) {
    const allDomainErrors = results.every(result =>
      ['ENOTFOUND', 'ENODATA', 'NXDOMAIN'].includes(
        result.error ?? ''
      )
    );

    if (allDomainErrors) {
      return {
        status: 'INCONCLUSIVO',
        evaluation:
          'Nenhum servidor encontrou registros IPv4 para o domínio. Verifique se o domínio existe e se possui registro A.'
      };
    }

    return {
      status: 'CRITICO',
      evaluation:
        'Nenhum dos servidores DNS consultados conseguiu resolver o domínio. Há uma possível falha de resolução DNS ou de comunicação com os servidores.'
    };
  }

  return {
    status: 'INCONCLUSIVO',
    evaluation: 'Não foi possível concluir o diagnóstico DNS.'
  };
}

export async function testDnsResolution(
  domainInput: string,
  configuredDns: string[]
): Promise<DnsConnectivityResult> {
  const domain = normalizeDomain(domainInput);

  const validConfiguredDns = [
    ...new Set(
      configuredDns.filter(server => isIP(server) === 4)
    )
  ];

  const servers: Array<{
    server: string;
    type: DnsServerResult['type'];
  }> = [
    ...validConfiguredDns.map(server => ({
      server,
      type: 'CONFIGURADO' as const
    })),
    ...PUBLIC_DNS
  ];

  const results = await Promise.all(
    servers.map(server =>
      queryDnsServer(domain, server.server, server.type)
    )
  );

  const classification = classifyDnsResults(results);

  return {
    success: results.some(result => result.success),
    status: classification.status,
    domain,
    command: `Consulta DNS A: ${domain}`,
    executedAt: new Date().toISOString(),
    results,
    evaluation: classification.evaluation
  };
}
