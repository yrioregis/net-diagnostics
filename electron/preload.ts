
import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('netDiagnostics', {
    cancelDiagnostic: () =>
      ipcRenderer.invoke('diagnostic:cancel'),

    saveReport: (content: string, target: string, generatedAt: string) =>
      ipcRenderer.invoke('report:save', content, target, generatedAt),

    identifyNetwork: () =>
      ipcRenderer.invoke('diagnostic:identify-network'),

    testGateway: (gateway: string, packets: number, timeoutMs: number) =>
      ipcRenderer.invoke(
        'diagnostic:test-gateway',
        gateway,
        packets,
        timeoutMs
      ),

    testDns: (domain: string, configuredDns: string[]) =>
      ipcRenderer.invoke(
      'diagnostic:test-dns',
      domain,
      configuredDns
    ),

    testConnectivity: (
      target: string,
      packets: number,
      timeoutMs: number
    ) =>
      ipcRenderer.invoke(
        'diagnostic:test-connectivity',
        target,
        packets,
        timeoutMs
      ),

    testTraceroute: (
      target: string,
      maxHops: number,
      timeoutPerHopMs: number
    ) =>
      ipcRenderer.invoke(
        'diagnostic:test-traceroute',
        target,
        maxHops,
        timeoutPerHopMs
      ),

    testTcp: (
      target: string,
      ports: number[],
      timeoutMs: number
    ) =>
      ipcRenderer.invoke(
        'diagnostic:test-tcp',
        target,
        ports,
        timeoutMs
      ),

    testHttp: (target: string, timeoutMs: number) =>
    ipcRenderer.invoke(
      'diagnostic:test-http',
      target,
      timeoutMs
    )

});
