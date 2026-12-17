
interface NetworkInterfaceInfo {
  name: string;
  ipv4: string[];
  gateway: string[];
  dns: string[];
  macAddress: string | null;
  active: boolean;
}

interface NetworkIdentificationResult {
  success: boolean;
  command: string;
  executedAt: string;
  interfaces: NetworkInterfaceInfo[];
  activeInterface: NetworkInterfaceInfo | null;
  rawOutput: string;
}

interface NetDiagnosticsAPI {
  cancelDiagnostic(): Promise<void>;
  saveReport(content: string, target: string, generatedAt: string): Promise<string | null>;

  identifyNetwork(): Promise<NetworkIdentificationResult>;

  testGateway(
    gateway: string,
    packets: number,
    timeoutMs: number
  ): Promise<GatewayConnectivityResult>;

  testDns(
    domain: string,
    configuredDns: string[]
  ): Promise<DnsConnectivityResult>;

  testConnectivity(
    target: string,
    packets: number,
    timeoutMs: number
  ): Promise<ExternalConnectivityResult>;

  testTraceroute(
    target: string,
    maxHops: number,
    timeoutPerHopMs: number
  ): Promise<TracerouteResult>;

  testTcp(
    target: string,
    ports: number[],
    timeoutMs: number
  ): Promise<TcpConnectivityResult>;

  testHttp(
    target: string,
    timeoutMs: number
  ): Promise<HttpDiagnosticResponse>;

}

interface Window {
  netDiagnostics: NetDiagnosticsAPI;
}

interface GatewayConnectivityResult {
  success: boolean;
  status: 'NORMAL' | 'ATENCAO' | 'CRITICO' | 'INCONCLUSIVO';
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

interface DnsServerResult {
  server: string;
  type: 'CONFIGURADO' | 'GOOGLE' | 'CLOUDFLARE';
  success: boolean;
  resolvedAddresses: string[];
  responseTimeMs: number | null;
  error: string | null;
}

interface DnsConnectivityResult {
  success: boolean;
  status:
    | 'NORMAL'
    | 'ATENCAO'
    | 'CRITICO'
    | 'INCONCLUSIVO'
    | 'NAO_APLICAVEL';
  domain: string;
  command: string;
  executedAt: string;
  results: DnsServerResult[];
  evaluation: string;
}


interface ConnectivityTargetResult {
  target: string;
  type: 'GOOGLE' | 'CLOUDFLARE' | 'DESTINO_INFORMADO';
  success: boolean;
  status: 'NORMAL' | 'ATENCAO' | 'CRITICO' | 'INCONCLUSIVO';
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

interface ExternalConnectivityResult {
  success: boolean;
  status: 'NORMAL' | 'ATENCAO' | 'CRITICO' | 'INCONCLUSIVO';
  command: string;
  executedAt: string;
  packets: number;
  timeoutMs: number;
  results: ConnectivityTargetResult[];
  evaluation: string;
}


interface TracerouteHop {
  hop: number;
  address: string | null;
  responseTimes: Array<number | null>;
  averageResponseTime: number | null;
  responded: boolean;
  rawOutput: string;
}

interface TracerouteTargetResult {
  target: string;
  resolvedAddress: string | null;
  type: 'GOOGLE' | 'CLOUDFLARE' | 'DESTINO_INFORMADO';
  executionSuccess: boolean;
  destinationReached: boolean;
  status: 'NORMAL' | 'ATENCAO' | 'INCONCLUSIVO';
  totalHops: number;
  respondingHops: number;
  timedOutHops: number;
  hops: TracerouteHop[];
  durationMs: number;
  error: string | null;
  rawOutput: string;
}

interface TracerouteResult {
  success: boolean;
  status: 'NORMAL' | 'ATENCAO' | 'INCONCLUSIVO';
  command: string;
  executedAt: string;
  maxHops: number;
  timeoutPerHopMs: number;
  results: TracerouteTargetResult[];
  evaluation: string;
}


interface TcpPortResult {
  host: string;
  port: number;
  success: boolean;
  status: 'NORMAL' | 'ATENCAO' | 'CRITICO' | 'INCONCLUSIVO';
  connected: boolean;
  responseTimeMs: number | null;
  errorCode: string | null;
  error: string | null;
}

interface TcpTargetResult {
  target: string;
  type: 'GOOGLE' | 'CLOUDFLARE' | 'DESTINO_INFORMADO';
  results: TcpPortResult[];
  openPorts: number;
  refusedPorts: number;
  timeoutPorts: number;
  status: 'NORMAL' | 'ATENCAO' | 'CRITICO' | 'INCONCLUSIVO';
}

interface TcpConnectivityResult {
  success: boolean;
  status: 'NORMAL' | 'ATENCAO' | 'CRITICO' | 'INCONCLUSIVO';
  command: string;
  executedAt: string;
  ports: number[];
  timeoutMs: number;
  results: TcpTargetResult[];
  evaluation: string;
}


interface HttpDiagnosticResult {
  success: boolean;
  status: 'NORMAL' | 'ATENCAO' | 'CRITICO' | 'INCONCLUSIVO';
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

interface HttpDiagnosticResponse {
  success: boolean;
  status: 'NORMAL' | 'ATENCAO' | 'CRITICO' | 'INCONCLUSIVO';
  command: string;
  executedAt: string;
  timeoutMs: number;
  result: HttpDiagnosticResult;
  evaluation: string;
}
