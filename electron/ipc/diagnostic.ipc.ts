
import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { cancelAll, runCancellable } from '../../engine/cancel';
import { identifyNetwork } from '../../engine/stages/network';
import { testGatewayConnectivity } from '../../engine/stages/gateway';
import { testDnsResolution } from '../../engine/stages/dns';
import { testExternalConnectivity } from '../../engine/stages/connectivity';
import { testTraceroute } from '../../engine/stages/traceroute';
import { testTcpConnectivity } from '../../engine/stages/tcp';
import { testHttpDiagnostic } from '../../engine/stages/http';

function reportFileName(target: string, generatedAt: string): string {
  let host = target.trim();
  try {
    host = new URL(host.includes('://') ? host : `https://${host}`).hostname;
  } catch {
    // Mantém o texto informado; é higienizado abaixo.
  }
  host = host.replace(/[^a-zA-Z0-9.-]+/g, '_').slice(0, 100) || 'destino';

  const d = new Date(generatedAt);
  const p = (n: number) => String(n).padStart(2, '0');
  const date = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  const time = `${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;

  return `NetDiagnostic_${host}_${date}_${time}.txt`;
}

export function registerDiagnosticIpc(): void {
  ipcMain.handle('diagnostic:cancel', event => {
    if (!event.senderFrame?.url.startsWith('file://')) {
      throw new Error('Origem da solicitação não autorizada.');
    }
    cancelAll();
  });

  ipcMain.handle(
    'report:save',
    async (event, content: string, target: string, generatedAt: string) => {
      const win = BrowserWindow.fromWebContents(event.sender);

      if (!win || !event.senderFrame?.url.startsWith('file://')) {
        throw new Error('Origem da solicitação não autorizada.');
      }

      const { canceled, filePath } = await dialog.showSaveDialog(win, {
        title: 'Salvar relatório',
        defaultPath: path.join(app.getPath('documents'), reportFileName(target, generatedAt)),
        filters: [{ name: 'Arquivo de texto', extensions: ['txt'] }]
      });

      if (canceled || !filePath) return null;

      // BOM e CRLF para abrir corretamente no Bloco de Notas.
      await writeFile(filePath, '\uFEFF' + content.replace(/\r?\n/g, '\r\n'), 'utf8');
      return filePath;
    }
  );

  ipcMain.handle(
    'diagnostic:identify-network',
    async (event) => {
      const senderUrl = event.senderFrame?.url;

      if (!senderUrl?.startsWith('file://')) {
        throw new Error('Origem da solicitação não autorizada.');
      }

      return runCancellable(() => identifyNetwork());
    }
  );

  ipcMain.handle(
    'diagnostic:test-gateway',
        async (event, gateway: string, packets: number, timeoutMs: number) => {
            const senderUrl = event.senderFrame?.url;

            if (!senderUrl?.startsWith('file://')) {
                throw new Error('Origem da solicitação não autorizada.');
            }

            return runCancellable(() => testGatewayConnectivity(gateway, packets, timeoutMs));
        }
    );

    ipcMain.handle(
        'diagnostic:test-dns',
            async (
            event,
            domain: string,
            configuredDns: string[]
        ) => {
        const senderUrl = event.senderFrame?.url;

        if (!senderUrl?.startsWith('file://')) {
            throw new Error('Origem da solicitação não autorizada.');
        }

        return runCancellable(() => testDnsResolution(domain, configuredDns));
        }
    );


    ipcMain.handle(
        'diagnostic:test-connectivity',
            async (
                event,
                target: string,
                packets: number,
                timeoutMs: number
            ) => {
            const senderUrl = event.senderFrame?.url;

            if (!senderUrl?.startsWith('file://')) {
            throw new Error('Origem da solicitação não autorizada.');
            }

            return runCancellable(() => testExternalConnectivity(target, packets, timeoutMs));
        }
    );

    ipcMain.handle(
        'diagnostic:test-traceroute',
        async (event, target: string, maxHops: number, timeoutPerHopMs: number) => {
            const senderUrl = event.senderFrame?.url;

            if (!senderUrl?.startsWith('file://')) {
            throw new Error('Origem da solicitação não autorizada.');
            }

            return runCancellable(() => testTraceroute(target, maxHops, timeoutPerHopMs));
        }
    );

    ipcMain.handle(
        'diagnostic:test-tcp',
        async (event, target: string, ports: number[], timeoutMs: number) => {
            const senderUrl = event.senderFrame?.url;

            if (!senderUrl?.startsWith('file://')) {
            throw new Error('Origem da solicitação não autorizada.');
            }

            return runCancellable(() => testTcpConnectivity(target, ports, timeoutMs));
        }
    );

    ipcMain.handle(
        'diagnostic:test-http',
        async (event, target: string, timeoutMs: number) => {
            const senderUrl = event.senderFrame?.url;

            if (!senderUrl?.startsWith('file://')) {
            throw new Error('Origem da solicitação não autorizada.');
            }

            return runCancellable(() => testHttpDiagnostic(target, timeoutMs));
        }
    );

}
