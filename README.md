# Net Diagnostics

Aplicativo desktop para investigar problemas de conectividade de rede no Windows. Ele executa verificações sequenciais para ajudar a identificar em qual etapa a comunicação está falhando e apresenta os resultados e a saída técnica de cada teste.

## O que a aplicação verifica

O diagnóstico é composto por estas etapas:

1. Identificação das interfaces de rede, endereços IPv4, gateway e DNS configurados.
2. Conectividade com o gateway local.
3. Resolução DNS do domínio informado (não se aplica quando o destino é um endereço IP).
4. Conectividade externa.
5. Rastreamento da rota até o destino.
6. Conectividade TCP.
7. Comunicação HTTP/HTTPS e informações de TLS.
8. Consolidação dos resultados e recomendações.

A tela também exibe um resumo, métricas de latência e perda de pacotes, o progresso e a saída dos testes. É possível cancelar o diagnóstico, repetir uma etapa e copiar ou salvar o relatório técnico consolidado em `.txt`.

> Os resultados ajudam na investigação, mas não determinam por si só a causa de todos os problemas. Por exemplo, uma rede pode bloquear ICMP (ping) enquanto TCP e HTTP continuam funcionando.

## Requisitos

- Windows, pois os diagnósticos utilizam ferramentas de rede do sistema, como `ipconfig`, `ping` e `tracert`.
- Node.js e npm instalados.
- Acesso à internet para testar destinos externos.

## Instalação e execução

Abra um terminal na pasta do projeto e instale as dependências:

```bash
npm install
```

Inicie o aplicativo:

```bash
npm start
```

O comando compila os arquivos TypeScript para `dist/` e abre a aplicação desktop.

## Como executar um diagnóstico

1. Inicie o aplicativo com `npm start`.
2. Informe um domínio ou endereço IP no campo **Domínio ou IP**. O padrão é `google.com.br`.
3. Ajuste **Pacotes** e **Timeout (ms)**, se necessário. Os valores iniciais são 20 pacotes e 1000 ms.
4. Clique em **Iniciar Diagnóstico** e acompanhe o progresso e as etapas na tela.
5. Se necessário, clique em uma etapa para consultar seus detalhes ou use **Repetir etapa**. Durante a execução, **Cancelar** interrompe os testes.
6. Use **Exportar relatório** para copiar o relatório ou salvá-lo como arquivo `.txt`.

## Compilar e empacotar

Para compilar apenas o código TypeScript:

```bash
npm run build
```

Para gerar um instalador Windows ou uma versão portátil:

```bash
npm run dist
npm run dist:portable
```

Os pacotes são gerados na pasta `release/`.
