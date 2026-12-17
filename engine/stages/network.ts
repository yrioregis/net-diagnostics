import { currentSignal } from '../cancel';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import iconv from 'iconv-lite';

const execFileAsync = promisify(execFile);

export interface NetworkInterfaceInfo {
  name: string;
  ipv4: string[];
  gateway: string[];
  dns: string[];
  macAddress: string | null;
  active: boolean;
}

export interface NetworkIdentificationResult {
  success: boolean;
  command: string;
  executedAt: string;
  interfaces: NetworkInterfaceInfo[];
  activeInterface: NetworkInterfaceInfo | null;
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

function extractIPv4(value: string): string[] {
  const matches = value.match(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g) ?? [];

  return [...new Set(matches.filter(isValidIPv4))];
}

function extractField(
  block: string,
  patterns: RegExp[],
  type: 'ipv4' | 'text' = 'text'
): string[] {
  const lines = block.split(/\r?\n/);
  const values: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (!patterns.some(pattern => pattern.test(line))) {
      continue;
    }

    const separatorIndex = line.indexOf(':');

    if (separatorIndex === -1) {
      continue;
    }

    const inlineValue = line.substring(separatorIndex + 1).trim();

    if (type === 'ipv4') {
      values.push(...extractIPv4(inlineValue));

      // Captura endereços IPv4 apresentados na linha seguinte.
      for (let j = i + 1; j < lines.length; j++) {
        const nextLine = lines[j].trim();

        // O próximo campo começa com um rótulo e dois-pontos.
        if (/^[^:]+\.{2,}.*:/.test(nextLine)) {
          break;
        }

        const nextIPs = extractIPv4(nextLine);

        if (nextIPs.length > 0) {
          values.push(...nextIPs);
        } else if (nextLine) {
          break;
        }
      }
    } else if (inlineValue) {
      values.push(inlineValue);
    }
  }

  return [...new Set(values)];
}


function parseNetworkInterfaces(
  output: string
): NetworkInterfaceInfo[] {
  const lines = output.split(/\r?\n/);
  const interfaces: NetworkInterfaceInfo[] = [];

  let currentName: string | null = null;
  let currentLines: string[] = [];

  function processInterface(): void {
    if (!currentName) return;

    const block = currentLines.join('\n');

    const ipv4 = extractField(
      block,
      [/endereço ipv4/i, /ipv4 address/i],
      'ipv4'
    );

    const gateway = extractField(
      block,
      [/gateway padrão/i, /default gateway/i],
      'ipv4'
    );

    const dns = extractField(
      block,
      [/servidores dns/i, /dns servers/i],
      'ipv4'
    );

    const macAddress =
      extractField(
        block,
        [/endereço físico/i, /physical address/i]
      )[0] ?? null;

    const disconnected =
      /estado da mídia.*mídia desconectada/i.test(block) ||
      /media state.*media disconnected/i.test(block);

    const active =
      !disconnected &&
      ipv4.some(ip => !ip.startsWith('127.')) &&
      gateway.length > 0;

    interfaces.push({
      name: currentName,
      ipv4,
      gateway,
      dns,
      macAddress,
      active
    });
  }

  for (const line of lines) {
    const headerMatch = line.match(
      /^\s*(?:Adaptador|Adapter)\s+(.+):\s*$/i
    );

    if (headerMatch) {
      processInterface();

      currentName = line.trim();
      currentLines = [];

      continue;
    }

    if (currentName) {
      currentLines.push(line);
    }
  }

  processInterface();

  return interfaces;
}


export async function identifyNetwork():
Promise<NetworkIdentificationResult> {
  const command = 'ipconfig /all';

  const { stdout } = await execFileAsync(
    'ipconfig.exe',
    ['/all'],
    {
      encoding: 'buffer',
      timeout: 15000,
      windowsHide: true,
      signal: currentSignal(),
      maxBuffer: 1024 * 1024
    }
  );

  const rawOutput = iconv.decode(stdout, 'cp850');

  const interfaces = parseNetworkInterfaces(rawOutput);

  const activeInterface =
    interfaces.find(network => network.active) ?? null;

  return {
    success: true,
    command,
    executedAt: new Date().toISOString(),
    interfaces,
    activeInterface,
    rawOutput
  };
}
