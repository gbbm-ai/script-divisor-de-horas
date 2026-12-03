# Martorelli Advogados
## Cálculo de divisor de horas

Script em Node.js para conversão de fichas financeiras em PDF, automatizando o cálculo do divisor de horas.

### Funcionalidades
- Extração automatizada das fichas financeiros em PDFs.
- Geração e preenchimento de planilhas no Google Sheets com cálculos do divisor de horas.

### Requisitos
Certifique-se de atender aos seguintes requisitos antes de executar o script:

1. **Node.js**: Tenha o Node.js instalado em seu dispositivo (versão recomendada: *current*). Baixe [aqui](https://nodejs.org/en/download/prebuilt-installer).
2. **Dependências do projeto**:
   - Após clonar o repositório, execute o comando `npm install` ou `npm i` no terminal dentro do diretório do projeto.
3. **Acesso à planilha modelo**:
   - Verifique se você tem acesso à planilha **"Modelo - Divisor de horas"** no Google Sheets. Acesse [este link](https://docs.google.com/spreadsheets/d/1Bd1gsrSI7mYvdtIekKOlyGor9QR0BFuH9t9E7g4Wm7s/edit) com sua conta Google.
4. **Autorização da sua conta Google**:
   - Durante a execução, o script solicitará permissão para acessar sua conta Google. Este processo será realizado apenas na primeira execução.

### Passo-a-passo para a execução do script
1. **Fazer o download do .zip do projeto**:
Vá até a área de "Releases" deste projeto [neste link](https://github.com/gbbm-ai/script-divisor-de-horas/releases) e baixe a última versão do `Source code (zip)`.

2. **Instalar as dependências**:
Na primeira vez que for executar o script, execute o seguinte comando no diretório em que o projeto foi extraído (Utilizar o **Terminal** ou o **Prompt de Comando**):
```bash
npm install
```
Isso instalará as dependências necessárias para o script funcionar.

3. **Adicionar os PDFs**:
Coloque os arquivos PDF das fichas financeiras no diretório `input/`.

4. **Executar o script**:
Execute o comando:
```bash
npm run script
```
- Na primeira execução, uma URL será exibida no terminal para autenticação. O navegador será aberto para que você autorize o acesso à sua conta Google.
- Após a autorização ser realizada autorizar, você poderá fechar a aba do navegador e abrir o Terminal novamente.

Alternativa no Windows: dê dois cliques em `rodar.bat` (instala as dependências na primeira vez e roda o script).

5. **Revisar o relatório**:
Ao final, o script grava `relatorios/relatorio-AAAA-MM-DD_HH-MM.csv` (abre no Excel). Ele traz, para cada ficha, o link da planilha, as rubricas somadas e os **alertas**:
- rubricas excluídas, como o `200.60`;
- rubricas parecidas não mapeadas;
- linhas cuja soma não bate com a coluna Total;
- anos com menos de 12 meses de subsídio;
- pendências do Terço de férias (pagamento parcial, subsídio zero, dois 133 no mesmo mês).

**Revise os alertas antes de usar o cálculo.**

Os PDFs processados com sucesso são movidos para `input/processados/`. Um PDF com erro fica em `input/` e não interrompe os demais.

### Regras de cálculo
O tratamento de cada rubrica (o que é somado, o que é excluído e por quê) está em [`RUBRICAS.md`](RUBRICAS.md). Toda mudança nas regras deve ser registrada lá.

As abas "Gratificação natalina" e "Terço de férias" do modelo vão até 2024. O script acrescenta automaticamente as linhas dos anos seguintes, até o último ano da ficha com 13º pago.

A planilha gerada traz **notas nas células** (triângulo no canto; passe o mouse para ler):
- somas de rubricas;
- códigos excluídos;
- anos parciais;
- **"Conferir"** em todo valor negativo, que também aparece em vermelho na coluna de diferença.

O Réu e o Terço de férias são preenchidos automaticamente. No Terço de férias:
- há uma linha por pagamento do adicional de férias (133), inclusive quando há duas ou mais férias no ano;
- a média do noturno devido vai do pagamento anterior (inclusive) até o mês anterior às férias, no máximo 12 meses;
- o divisor (coluna H) é sempre 3;
- a diferença é J − C. Se o 133 for menor que 0,15 do subsídio do mês (pagamento parcial), a diferença é proporcional, (C ÷ I) × F, como nas planilhas manuais, e a linha recebe uma pendência para conferir.

Se a ficha tiver **mais de um vínculo**, o script gera uma planilha por vínculo. Se o PDF juntar **emissões diferentes** do mesmo ano, vale a mais recente. Detalhes em `RUBRICAS.md`.

A versão do script que gerou o cálculo fica registrada na aba "Dados principais" (coluna F).

### Testes
Antes de publicar qualquer mudança nas regras, rode:
```bash
npm test
```
Os testes usam uma ficha fictícia, sem dados de clientes.

### Segurança e dados pessoais
- Os PDFs em `input/`, os relatórios e a pasta `keys/` **não são versionados** (ver `.gitignore`). Nunca os envie ao GitHub.
- Se a autorização do Google expirar, o script pede um novo login automaticamente.

### Notas importantes
- Os PDFs processados devem ter o mesmo layout do exemplo fornecido neste repositório (`input/Modelo de ficha financeira compatível.pdf`).
- O ID da planilha modelo está no arquivo `config/paths.js`, podendo ser alterado a qualquer momento quando necessário.