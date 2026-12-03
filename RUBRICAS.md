# Dicionário de Rubricas

Este documento registra **como o script trata cada rubrica da ficha financeira e por quê**. Ele é a referência para explicar o cálculo em juízo. Qualquer mudança em `utils/parse-ficha.js` deve ser registrada aqui, com data e responsável.

- **Responsável pela aprovação:** _(preencher: sócio responsável pela tese)_
- **Responsável pela manutenção:** _(preencher)_
- **Última revisão:** 03/12/2026 (versão 1.5.3 do script)

## Regra geral

Todas as linhas com o **mesmo código-base** (os dígitos antes do ponto, de 1 a 3: `79`, `126`, `200`) e o **mesmo nome** são a mesma rubrica e são **somadas**. Exemplo: `200.40 13. SALARIO` + `200.67 13. SALARIO`.

O sufixo (`.00`, `.01`, `.30`, `.31`, `.34`, `.40`, `.67`...) parece indicar parcela, diferença ou competência, mas **o significado oficial ainda não foi confirmado** (ver pendências).

## Rubricas captadas

| Código-base | Nome na ficha | Campo na planilha | Como entra | Variações já vistas |
|---|---|---|---|---|
| 126 | SUBSIDIO | Subsídio (mês a mês) | Soma por mês | 126.00, 126.01, 126.31, 126.34 |
| 119 | ADICIONAL DE INSALUBRIDADE | Insalubridade (mês a mês) | Soma por mês | 119.00, 119.30, 119.31, 119.34 |
| 128 | COMPLEMENTO CONSTITUCIONAL | Complemento (mês a mês) | Soma por mês | 128.00 |
| 133 | ADICIONAL DE FERIAS | Adicional de férias (mês a mês) | Soma por mês | 133.00, 133.30, 133.34 |
| 140 | ADICIONAL NOTURNO | Adicional noturno pago e horas (mês a mês) | Soma por mês | 140.00, 140.21, 140.30, 140.31, 140.34 |
| 200 | 13. SALARIO | 13º pago (por ano) | Soma da coluna **Total** de cada linha | 200.40, 200.61, 200.67 |
| 79 | 13. SALARIO COMPL | 13º pago (por ano), somado ao 200 | Soma da coluna **Total** de cada linha | 79.40 (desde 2022), 79.60, 79.61 (desde 2024) |

**13º pago = soma de todas as rubricas de 13º do ano** (`200.xx` e `79.xx`), exceto a `200.60`. Exemplo de 2022: `200.40` 6.169,41 + `79.40` 1.323,78 = 7.493,19. Até a v1.4.0 a `79.40` não era lida, porque o código tem só 2 dígitos antes do ponto. **Decisão (02/12/2026):** `79.60` e `79.61` também somam (não seguem a exclusão da `200.60`).

**13º pela coluna Total:** algumas parcelas do 13º são pagas num mês comum e não na 13ª coluna. Exemplo: o `200.67` foi pago em dezembro. Por isso o script usa a coluna Total da linha.

## Códigos excluídos

| Código | Motivo | Fonte | Situação |
|---|---|---|---|
| 200.60 | 13º do **ano anterior**, pago no ano seguinte. Somá-lo contaria o mesmo 13º duas vezes. Indício: o valor do `200.60` de 2025 (7.264,12) é igual ao subsídio de 2024, e o de 2026 (7.614,98) é igual ao subsídio de 2025. | Inferência a partir de uma ficha (2020 a 2026) | **Pendente de confirmação oficial.** O valor excluído aparece como alerta no relatório. |

## Regra das horas do adicional noturno

As linhas de **quantidade** (sem vírgula) de `140.xx` são somadas como horas. **Exceção:** quando a quantidade é igual ao valor em reais sem centavos, em todos os meses com movimento, a linha é tratada como diferença ou retroativo e **não** entra nas horas. Exemplo: `140.34` com valor 51,94 e quantidade 51.

- **Fonte:** inferência a partir de uma ficha.
- **Situação:** pendente de confirmação.

## Alertas gerados no relatório

| Tipo | Quando |
|---|---|
| `conferencia` | A soma das colunas de uma linha não bate com a coluna Total, o que indica possível erro de leitura do PDF |
| `excluido` | Apareceu um código da lista de excluídos (informa o valor não somado) |
| `nao_mapeado` | Apareceu uma vantagem (código-base abaixo de 500) com NOTURN, SUBSIDIO, INSALUBRIDADE, FERIAS ou 13 no nome que não está nesta tabela |
| `meses` | Ano com subsídio em menos de 12 meses. "Meses trabalhados" usa esse número: conferir se houve afastamento |
| `periodo` | A ficha começa depois do início do período (faltam fichas), ou o devido nunca igualou o pago (sem data final da correção) |
| `vinculos` | A ficha tem mais de um vínculo; cada um gerou uma planilha |
| `emissoes` | O ano veio em mais de uma emissão; foi usada a mais recente |
| `duplicado` | O mesmo código aparece de novo no ano com outros valores |
| `identificacao` | Nome ou CPF não encontrados |
| `erro` | O arquivo não pôde ser processado |

**Filtro pelo período (desde a v1.5.0):** o terminal e o relatório mostram só o que entra no cálculo.
- Alertas de 13º (`excluido`, `meses`) aparecem só nos anos das abas anuais.
- Os demais alertas aparecem só nos anos com algum mês no período.
- "Rubricas somadas" lista só os códigos com valor nos meses do período.
- Alertas sem ano (vínculos, identificação, período, erro) sempre aparecem.
- O terminal informa quantos alertas foram omitidos.

## Vínculos e emissões

- **Mais de um vínculo** (duas identificações na mesma ficha): cada vínculo tem seu subsídio, insalubridade e noturno, e o divisor de 150 horas vale para cada um. O script gera **uma planilha por vínculo**, com "Ident. <número>" no nome. Antes, os vínculos se misturavam.
- **Mesmo ano em mais de uma emissão** (PDFs juntados com fichas emitidas em datas diferentes): vale a **emissão mais recente**, pela data "emitido via Portal do Servidor em …", e o relatório avisa. Antes, os valores eram somados em dobro ou a emissão antiga, incompleta, prevalecia.
- **Capa do PDF** (ex.: "DOC. 06 – FICHAS FINANCEIRAS", como pede o manual MMCC) e outras páginas sem "Ano Comp" são ignoradas. Antes, viravam um vínculo sem identificação, com erro, e o PDF não saía de `input`.
- **Mesmo código repetido** no mesmo ano, vínculo e emissão, com valores diferentes: não soma e gera o alerta `duplicado`.

## 13º a partir de 2022: só o valor da ficha

Desde 2022, o `200.40` corresponde **só ao subsídio de dezembro**: o 13º sobre insalubridade e noturno deixou de aparecer na ficha. Nas planilhas antigas, o "13º pago" de 2022 e 2023 foi aumentado à mão em (insalubridade + noturno do ano) / 12.

**Decisão (02/12/2026):** o "13º pago" recebe **apenas o valor que consta na ficha**, sem esse acréscimo. Planilhas antigas com o acréscimo manual divergem do script nesses anos; quando forem revisadas, o valor correto é o da ficha.

## Período do cálculo (v1.5.0, `services/periodo.js`)

Regras do manual MMCC, decididas em 02/12/2026:

1. **Início e prescrição quinquenal:** o cálculo começa no primeiro ano da ficha.
   - O marco da prescrição é o mesmo mês, 5 anos antes da geração da planilha (gerada em 12/2026 = prescrito antes de 12/2021).
   - Os meses e anos prescritos **continuam no cálculo**, com fundo cinza e nota. Assim a planilha serve também para cumprimento de sentença, em que o título pode fixar outro marco. A nota pede para conferir e excluir à mão, se for o caso.
   - O ano do marco recebe nota de "parcialmente prescrito" e entra inteiro.
   - As linhas do modelo antes do primeiro ano da ficha são apagadas; anos anteriores a 2016 ganham linhas.
   - **Decisão (02/12/2026):** manter e sinalizar, em vez de apagar como na primeira versão da v1.5.0.
2. **Fim:** o primeiro mês com horas > 0 e devido igual ao pago (±0,01), que é o mês da correção. Ele fica, com Total devido 0,00, e nenhum mês depois entra. Mês zerado por falta de horas não encerra. Mês com horas, mas sem remuneração nem noturno pago (devido 0 = pago 0), também não encerra: é preciso noturno pago maior que zero. Diferença que reaparece depois por retroativo (`126.31`, `119.31`, `126.34`...) não reabre. Se a correção não aparece na ficha, o cálculo vai até o último mês com valores e o relatório avisa.
3. **Sem diferença negativa:** Total devido (J), diferença do 13º (H) e diferença das férias (K) usam `MAX(0; …)`.
4. **Nada proporcional depois da correção:** as abas de 13º e de férias vão do primeiro ano da ficha até o ano **anterior** à correção.
5. **13º:**
   - "Total de adicional noturno" soma só os meses do período.
   - "Meses trabalhados" conta os meses do ano **civil** com subsídio `126.00` pago. Férias e meses sem horas contam.
   - **Decisão (02/12/2026):** o ano do início conta inteiro. Exemplo: início em 12/2021 = 12 meses em 2021, como na conferência manual, e não 1 mês. A ficha financeira não traz "01 - ATIVO" (a situação aparece como "Não informada"), por isso o subsídio é a prova de atividade.
6. **Astreintes, "Data final":** 1º dia do mês da correção (ex.: 01/04/2024), com nota "correção implantada na folha de 04/2024". Termo final das astreintes.

Caso de referência: `test/caso-12-2026.test.js`, de uma servidora da Saúde. A aba de diferenças vai de 01/2020 a 04/2024, com 23 meses prescritos e 29 não prescritos. O 13º de 2022 e 2023 e as férias de 2023 batem com a conferência manual. Como os prescritos entram, as férias de 2022 passam a somar 12 meses (06/2021 a 05/2022) em vez de 6.

## Notas na planilha gerada

Desde a versão 1.3.0, o script deixa notas nas células da planilha. As notas aparecem com um triângulo no canto da célula; passe o mouse para ler.

| Onde | Quando |
|---|---|
| Diferença do adicional noturno (B, C, D, E, I) | O valor do mês é soma de mais de uma rubrica. A nota lista os códigos e os valores |
| Gratificação natalina, coluna B (13º pago) | O 13º é soma de mais de um código, ou algum código foi excluído (ex.: `200.60`) |
| Gratificação natalina, coluna D (Meses trabalhados) | O ano teve subsídio em menos de 12 meses |
| Astreíntes, Data final | 1º dia do mês da correção (o dia exato da implantação não está na ficha) |
| Terço de férias, coluna D | Explica o preenchimento automático, ou pede preenchimento manual |
| Qualquer célula das três abas de cálculo | O valor calculado é negativo: **"Conferir"**. As colunas de diferença não ficam mais negativas (ver período e regras de cálculo) |

## Preenchimento automático

- **Réu:** "Estado de Alagoas" ou "UNCISAL - Universidade Estadual de Ciências da Saúde de Alagoas", conforme o cabeçalho da ficha. Se o cabeçalho não for reconhecido, o campo fica vazio e o relatório traz um alerta.
- **Terço de férias, colunas D, E e G** (antes manuais). A regra foi observada em 160 das 165 linhas completadas à mão nas planilhas antigas:
  - **D:** soma do noturno devido (coluna H da aba de diferenças) desde o mês das férias anteriores, ou dos 12 meses anteriores (o que for mais recente), até o mês anterior às férias;
  - **E:** número de meses dessa soma;
  - **G:** remuneração (coluna F) do mês das férias.

  Validação de 02/12/2026: a regra reproduziu exatamente **1.314 de 1.413** linhas preenchidas à mão em 245 planilhas (93%). Nas restantes, a maioria é erro de digitação no original. Por exemplo: o intervalo inclui o próprio mês das férias, a coluna E não bate com o intervalo, ou há intervalos malformados como `H45:53`.

  - **Uma ou mais férias no ano (decisão de 03/12/2026, substitui o "3 × N" de 02/12):** um único algoritmo, sem caso especial.
    - **Pagamentos:** cada mês do período com adicional de férias (`133.xx`; os códigos do mesmo mês são somados) gera uma linha, mesmo que haja dois no ano. O pagamento no primeiro mês do período e os pagamentos depois do fim do período não geram linha.
    - **Janela:** do pagamento anterior (inclusive; para o 1º, o início do período) até o mês anterior ao pagamento, no máximo 12 meses. Soma o noturno devido (coluna H da aba de diferenças). Meses sem horas contam.
    - **Divisor (coluna H):** sempre 3. A razão 133 pago ÷ subsídio (`126.xx`) do mês vai na nota da linha e abaixo de 0,15 indica **pagamento parcial** do terço: a diferença (coluna K) passa a ser proporcional, `=(C ÷ I) × F` (reflexo do noturno na parte do terço paga), como nas planilhas manuais com duas férias, e a linha recebe **PENDÊNCIA**. Nos demais pagamentos, K = `MAX(0; J − C)`. Subsídio zero → PENDÊNCIA e linha sem cálculo.
    - Conferência de 03/12/2026 em 245 planilhas manuais (1.413 linhas de Terço): o escritório usou divisor 3 em todas. Dos 1.422 pagamentos, só 206 têm razão entre 0,30 e 0,36, nenhum entre 0,15 e 0,19, e 1.148 ficam acima de 0,36 (o Estado calcula o terço sobre base maior que o subsídio). Por isso saíram as faixas do enunciado (0,30–0,36 → 3; 0,15–0,19 → 6) e a pendência ficou restrita à razão abaixo de 0,15. O divisor 6 também deixaria a conta inconsistente: H divide só a remuneração (G), e a média do noturno (F) entraria inteira em cada linha. Nos 70 anos com dois ou mais pagamentos, o escritório fez uma linha por pagamento em 64; a diferença do ano bateu com esta regra em 47 (com o antigo "3 × N", em 1).
    - **Dois códigos 133 no mesmo mês:** somados num pagamento, com PENDÊNCIA "dois períodos pagos juntos".
    - As pendências ficam em nota na linha e no relatório.
    - Todas as linhas recebem as mesmas colunas (A–K), com as fórmulas do modelo (I = G/H, J = F + I, K = MAX(0; J − C)).
  - **Férias em meses seguidos:** a nota avisa que pode ser complemento da mesma férias.
  - **Primeira férias da ficha:** a soma começa no primeiro mês da ficha. Os meses prescritos entram (ver Período do cálculo).
  - **Férias no primeiro mês do período:** fica para preenchimento manual.
  - **Férias depois do fim do período:** não geram linha.
- **Não automatizados:** o número do processo (não está na ficha) e o "11º dia após ciência da intimação" (astreintes).

## Parâmetros da tese (em `services/google.js`)

- Divisor de horas: **150** (Saúde, 30h). O divisor de 40h (Policial Civil e Policial Penal) previsto no manual MMCC **ainda não existe no script**: hoje toda planilha sai com 150.
- Percentual do adicional noturno: **50%**

## Pendências

1. Confirmar com o RH da SESAU ou a SEPLAG (ou no manual de rubricas do Portal do Servidor) o significado dos sufixos, sobretudo `200.60`, `.30`/`.31`/`.34` e `140.21`.
2. Guardar a resposta como fonte nesta página e remover "pendente" das regras confirmadas.
3. Confirmar o `200.60`: o valor bate com o subsídio do início do mesmo ano (3.459,11 = 50% de 6.918,21 em 2024; 7.264,12 em 2025; 7.614,98 em 2026). Segue excluída até decisão.
4. Divisor de 40h para policiais (ver parâmetros).

## Histórico

| Data | Versão | Mudança | Responsável |
|---|---|---|---|
| 03/12/2026 | 1.5.1 | Terço de férias: uma linha por pagamento (1 ou mais férias no ano), janela desde o pagamento anterior (máx. 12 meses), divisor sempre 3 (sai o "3 × N"); pendências para razão 133 ÷ subsídio abaixo de 0,15, subsídio zero e dois 133 no mesmo mês; conferido em 245 planilhas manuais | _(preencher)_ |
| 03/12/2026 | 1.5.2 | Terço de férias: pagamento parcial (razão 133 ÷ subsídio abaixo de 0,15) tem diferença proporcional (C ÷ I) × F, em vez de J − C; replica as 3 planilhas manuais com duas férias (todas as linhas de segunda férias iguais) | _(preencher)_ |
| 03/12/2026 | 1.5.3 | Astreintes: termo final (Data final) passa a ser o 1º dia do mês da correção, em vez do último | _(preencher)_ |
| 02/12/2026 | 1.5.0 | Decisão: meses prescritos ficam no cálculo, em cinza e com nota (marco = 5 anos antes da geração), para servir a cumprimentos de sentença | _(preencher)_ |
| 02/12/2026 | 1.5.0 | Período até a correção; diferenças nunca negativas; abas anuais só com anos completos antes da correção; 13º soma 79.xx; meses trabalhados automáticos; Terço desde o início do período; data final das astreintes | _(preencher)_ |
| 02/12/2026 | 1.4.0 | Decisão: 13º pago de 2022 em diante = só o valor da ficha (sem acréscimo manual) | _(preencher)_ |
| 02/12/2026 | 1.4.0 | Uma planilha por vínculo; emissão mais recente por ano; Terço com várias férias no ano; aviso de férias em meses seguidos | _(preencher)_ |
| 02/12/2026 | 1.3.0 | Notas de soma, exclusão e "Conferir" nos negativos; negativos em vermelho; Réu e Terço de férias (D, E, G) automáticos | _(preencher)_ |
| 02/12/2026 | 1.2.0 | Soma genérica por código-base, exclusão do 200.60, regra das horas espelho, conferência pela coluna Total, alertas | _(preencher)_ |
