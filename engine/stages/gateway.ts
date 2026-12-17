import { currentSignal } from '../cancel';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import iconv from 'iconv-lite';

const execFileAsync = promisify(execFile);

export type GatewayStatus =
  | 'NORMAL'
  | 'ATENCAO'
  | 'CRITICO'
  | 'INCONCLUSIVO';

export interface GatewayConnectivityResult {
  success: boolean;
  status: GatewayStatus;
  gateway: string;
  command: string;
  executedAt: string;
  packetsSent: number;
  packetsReceived: number;
  packetsLost: number;
  lossPercentage: number;
  latencyMin: number | null;
  latencyMax: number | null;
  latencyAverage: number | null;
  evaluation: string;
  rawOutput: string;
}

function isValidIPv4(ip: string): boolean {
  const parts = ip.split('.');

  return (
    parts.length === 4 &&
    parts.every(part => {
      if (!/^\d{1,3}$/.test(part)) return false;
      const value = Number(part);
      return value >= 0 && value <= 255;
    })
  );
}

function extractNumber(value: string): number {
  return Number(value.replace(',', '.'));
}

function classifyResult(
  lossPercentage: number,
  latencyAverage: number | null
): { status: GatewayStatus; evaluation: string } {

  if (lossPercentage > 5 || (latencyAverage !== null && latencyAverage > 100)) {
    return {
      status: 'CRITICO',
      evaluation: 'A comunicação com o gateway apresenta perda significativa de pacotes ou latência elevada.'
    };
  }

  if (lossPercentage > 0 || (latencyAverage !== null && latencyAverage > 50)) {
    return {
      status: 'ATENCAO',
      evaluation: 'A comunicação com o gateway foi estabelecida, mas apresenta perda de pacotes ou latência acima do esperado.'
    };
  }

  return {
    status: 'NORMAL',
    evaluation: 'A comunicação com o gateway está funcionando normalmente.'
  };
}

export async function testGatewayConnectivity(
  gateway: string,
  packets = 20,
  timeoutMs = 1000
): Promise<GatewayConnectivityResult> {

  if (!isValidIPv4(gateway)) {
    throw new Error('Endereço IPv4 do gateway inválido.');
  }

  if (!Number.isInteger(packets) || packets < 1 || packets > 100) {
    throw new Error('A quantidade de pacotes deve estar entre 1 e 100.');
  }

  if (!Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 10000) {
    throw new Error('O timeout deve estar entre 100 e 10000 ms.');
  }

  const command = `ping -n ${packets} -w ${timeoutMs} ${gateway}`;

  let rawOutput = '';

  try {
    const { stdout } = await execFileAsync(
      'ping.exe',
      ['-n', String(packets), '-w', String(timeoutMs), gateway],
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
    // O ping pode retornar código de saída diferente de zero
    // mesmo quando executou corretamente e detectou perda de pacotes.
    const output = (error as { stdout?: Buffer }).stdout;

    if (!output || output.length === 0) {
      throw new Error('Não foi possível executar o teste de conectividade com o gateway.');
    }

    rawOutput = iconv.decode(output, 'cp850');
  }

  const packetMatch = rawOutput.match(
    /(?:Enviados|Sent)\s*=\s*(\d+)[\s\S]*?(?:Recebidos|Received)\s*=\s*(\d+)[\s\S]*?(?:Perdidos|Lost)\s*=\s*(\d+)/i
  );

  if (!packetMatch) {
    return {
      success: false,
      status: 'INCONCLUSIVO',
      gateway,
      command,
      executedAt: new Date().toISOString(),
      packetsSent: packets,
      packetsReceived: 0,
      packetsLost: 0,
      lossPercentage: 0,
      latencyMin: null,
      latencyMax: null,
      latencyAverage: null,
      evaluation: 'Não foi possível interpretar as estatísticas retornadas pelo comando ping.',
      rawOutput
    };
  }

  const packetsSent = Number(packetMatch[1]);
  const packetsReceived = Number(packetMatch[2]);
  const packetsLost = Number(packetMatch[3]);

  const lossPercentage =
    packetsSent > 0 ? (packetsLost / packetsSent) * 100 : 0;

  const latencyMatch = rawOutput.match(
    /(?:Mínimo|Minimum)\s*=\s*(\d+)ms[\s\S]*?(?:Máximo|Maximum)\s*=\s*(\d+)ms[\s\S]*?(?:Média|Average)\s*=\s*(\d+)ms/i
  );

  const latencyMin = latencyMatch ? extractNumber(latencyMatch[1]) : null;
  const latencyMax = latencyMatch ? extractNumber(latencyMatch[2]) : null;
  const latencyAverage = latencyMatch ? extractNumber(latencyMatch[3]) : null;

  const classification = classifyResult(lossPercentage, latencyAverage);

  return {
    success: true,
    status: classification.status,
    gateway,
    command,
    executedAt: new Date().toISOString(),
    packetsSent,
    packetsReceived,
    packetsLost,
    lossPercentage,
    latencyMin,
    latencyMax,
    latencyAverage,
    evaluation: classification.evaluation,
    rawOutput
  };
}
