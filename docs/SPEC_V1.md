Construa a refatoração evolutiva da plataforma **Minha Prova Minha Vida**, que rode em **Web (Next.js 14 App Router na Vercel Hobby), Mobile (Expo SDK 52 Android e iOS), Banco/Auth/Storage (Supabase Free / PostgreSQL 16) e Microserviço PDF+OMR (Python FastAPI + Typst + OpenCV + ZXing)**: preservar integralmente o núcleo funcional consolidado das Fases 0 a 5 (`@mpmv/core`, 5 modos de diagramação incluindo `0,5 cm`, Nota Alvo com cadeado, QR HMAC, leitura OMR via 4 fiduciais, fila offline SQLite e portal `/resultado` em 4 níveis), simplificar radicalmente a experiência de uso do professor com fluxos guiados, entregar os 14 itens P1–P4 do `RoadMap.md` e garantir operação sustentável em **escopo 100% gratuito** (Free Tier na nuvem + execução local nativa no Windows sem Docker obrigatório). Ele precisa atingir **0 falhas nos portões automatizados, 100% de acurácia OMR sob marca d'água e isolamento multi-professor estrito** e permitir **que qualquer professor autorizado ou cadastrado gratuitamente crie questões com LaTeX/imagens, monte provas em grupo ou individuais com cabeçalho em imagem, gere PDFs multipágina com PIN aleatório por prova, corrija via câmera Web/Mobile (online ou offline) e libere resultados controlados aos alunos sem custo de infraestrutura**.

## PRIORIDADES (nesta ordem, quando entrarem em conflito)

1. **Facilidade de uso:** UX guiada sem atrito (stepper no montador, barra LaTeX visual, autocompletar de matérias, colagem em massa de alunos, feedback claro de carregamento) e execução local em 1 comando (`npm run dev:local`).
2. **Confiabilidade:** Precisão de 100% na leitura OMR mesmo com marca d'água horária e modo `0,5 cm`, paginação isolada por prova preservando duplex par, isolamento rigoroso por `owner_email` no RLS/repositório e integridade histórica ao editar/excluir provas ou alunos.
3. **Custo zero (Free Tier):** Arquitetura 100% compatível com Vercel Hobby (`<= 4,5 MB` por payload), Supabase Free (`500 MB` DB / `1 GB` Storage), host Docker gratuito para `exam-engine` (Render/Koyeb/HF Spaces) e Expo Go/EAS Free, com travas anti-abuso comercial por conta.
4. **Abrangência de recursos:** Conclusão integral das Ondas 1 a 4, incluindo cadastro aberto, recuperação de senha, Entrar com o Google sincronizado no Web e no Mobile Expo e elaboração de provas em grupo com privacidade padrão.

## RESTRIÇÕES

Tecnologia e dependências: `pnpm@9.15.4` + Turborepo em monorepo; `react@18.3.1` e `react-dom@18.3.1` fixados em `apps/web` (`next@14.2.28`) e `apps/mobile` (`expo@~52.0.38`, `react-native@0.76.7`); `@mpmv/core` em TypeScript puro (`zod`); `supabase/` em PostgreSQL 16 + RLS + Auth + Storage; `services/exam-engine` em Python 3.12+/3.14 + FastAPI + Typst + `opencv-python-headless` + `zxing-cpp` + `pypdf` + `pypdfium2`. Proibido introduzir serviços pagos (Redis pago, filas pagas, serviços de e-mail pagos ou geração por IA paga). Para Google OAuth no Mobile Expo, utilizar `expo-web-browser` / `expo-auth-session` com esquema `mpmv://auth/callback`.

Origem de dados e recursos: Operação dual obrigatória — em nuvem Free Tier via Supabase Auth (E-mail/Senha + Google OAuth PKCE), PostgreSQL e Supabase Storage (`question-images`, `omr-scans`, `exam-pdfs`), e em ambiente local Windows sem Docker via `.venv` Python + fallback JSON/disco em `apps/web/.local-storage/`. Toda imagem enviada pelo usuário (cabeçalho ou questão) deve ser comprimida no cliente antes do upload para `<= 350 KB` (respeitando o limite de `4,5 MB` da Vercel Hobby e economizando cota de `1 GB` do Supabase Storage Free).

Formato de entrega: Monorepo pronto para deploy gratuito (Vercel para `apps/web`, migrations `0001`–`0003` para Supabase Free, `services/exam-engine/Dockerfile` slim pronto para host gratuito e Expo Go/EAS Free para `apps/mobile`), comando único `npm run dev:local` na raiz iniciando `exam-engine` e `apps/web` juntos no Windows, pasta auxiliar `trabalho/` adicionada ao `.gitignore`, commits atômicos em PT-BR Conventional Commits na branch `main` e `AGENTS.md` atualizado abaixo de `24.000` bytes. Informe tamanho máximo de imagens comprimidas em KB, contagem de rotas compiladas no Next.js, latência de compilação PDF/preview/OMR e tamanho em bytes do `AGENTS.md`.

Engenharia e runtime: `apps/web/src/middleware.ts` roda em Edge Runtime e deve validar a assinatura HMAC-SHA256 do cookie `mpmv_session` exclusivamente via `crypto.subtle` (proibido importar `node:crypto`). Todas as consultas em `apps/web/src/lib/store.ts` e políticas RLS em `supabase/migrations/0003_*.sql` devem aplicar filtro estrito por `owner_email` (ou vínculo explícito de grupo). `services/exam-engine/app/pdf/omr_geometry.py` permanece como fonte única de coordenadas entre PDF e OMR. Chamadas Web/Mobile ao `exam-engine` devem tratar cold start de hosts gratuitos com timeout adequado, retry automático idempotente e mensagem de estado amigável (`"Acordando motor PDF..."`).

Originalidade e referências: Usar `AGENTS.md`, `RoadMap.md` e `HANDOFF.md` como referências arquiteturais e de governança internas; manter `trabalho/`, `.local-storage/` e `.env` fora do Git; não copiar assets ou códigos proprietários de terceiros.

## ALVO

Ambiente alvo: Produção gratuita em nuvem (Vercel Hobby + Supabase Free + container Docker gratuito para `exam-engine` + Expo Android/iOS) e desenvolvimento/verificação local nativa no Windows 11 (`NT 10.0.26300.0`, Node `v24.19.0`, npm `12.1.0`, `pnpm@9.15.4` local, Python `.venv` `3.14.7`, Git `2.55.0`, sem Docker CLI local).

Metas mensuráveis (SLA): Em instância quente / execução local: compilação PDF de 1 variação `< 1,5 s`; preview multipágina de até 6 páginas `< 3,0 s`; leitura e correção OMR `< 1,2 s` por foto com `100%` de acurácia E2E sob rotação de `4°`, perspectiva, ruído gaussiano e marca d'água horária; payload de imagem comprimida no cliente `<= 350 KB`; `0` erros em `npm run typecheck`, `npm run test`, `pytest` e `next build`. Durante o cenário roteirizado de verificação ponta a ponta (upload de cabeçalho em imagem, compilação com marca d'água + multi-variação, preview multipágina, leitura OMR E2E e chamadas caixa-preta de isolamento multi-professor, PIN por prova e cotas anti-abuso).

## ESPECIFICAÇÃO

Núcleo funcional:

1. **Onda 1 — UX Guiada e Ganhos Rápidos (P1):**
   - **Montador Guiado (Stepper):** Refatorar `apps/web/src/app/avaliacoes/[id]/page.tsx` em fluxo passo a passo (`1. Questões` → `2. Notas e Cadeado` → `3. Cabeçalho e Layout` → `4. Preview e PDF`) com salvamento automático/indicador de status claro e acesso direto entre etapas.
   - **Cabeçalho em Imagem:** Upload, compressão cliente `<= 350 KB`, miniatura de preview e botão de remover vinculados a `headerConfig.customHeaderBase64` em `/avaliacoes/[id]` e `/so-gabarito` (`apps/web/src/app/api/answer-sheets/generate/route.ts`).
   - **Barra LaTeX Visual e Autocomplete de Matérias:** Paleta de botões em `RichTextEditor.tsx` inserindo templates válidos (`\frac{}{}`, `\sqrt{}`, `^{}`, `_{}`, `\sum`, `\int`, `\alpha`, `\beta`, matrizes) 100% compatíveis com `latex_to_typst_math` em `richtext_to_typst.py`; autocompletar de `subjects` já cadastradas no banco em `/questoes`.
   - **Colagem em Massa de Alunos e Presets no Só Gabarito:** Caixa de colagem rápida em texto tabular (TSV, vírgula ou `;`) em `/turmas` com pré-visualização antes do `POST /api/classes/[id]/students`; seletor de presets (incluindo `ultra_compact` `0,5 cm` e clássicos) e modo nominal/avulso em `/so-gabarito`.

2. **Onda 2 — Operações de Dados, PDF Avançado e Proteção Anti-Abuso (P2):**
   - **Exclusão de Prova e Edição de Turma/Aluno/PIN:** Implementar `DELETE /api/exams/[id]` com modal de confirmação preservando `print_jobs` e notas já corrigidas; implementar `PATCH` e `DELETE` em turmas (`/api/classes/[id]`) e alunos (`/api/classes/[id]/students/[studentId]`) com arquivamento lógico quando houver `grading_submissions` vinculadas e validação de unicidade de matrícula.
   - **Total de Páginas por Prova e Preview Multipágina:** Ajustar `_page_preamble` e compilação em `services/exam-engine/app/pdf/typst_builder.py` para exibir `Página X de Y` isolada por variação de prova (mantendo `#pagebreak(to: "odd")` do modo duplex); estender `/v1/pdf/preview` em `main.py` para suportar `?output=json` retornando array de páginas PNG (até 6 páginas por chamada) mantendo retrocompatibilidade estrita de `?output=png` binário, e atualizar o modal de preview em `/avaliacoes/[id]` com navegação entre páginas.
   - **Proteção Anti-Abuso e Marca d'Água Horária:** Adicionar marca d'água translúcida horária + selo discreto `"Uso Educacional Gratuito"` no `typst_builder.py` (ativada em modo demonstração/não verificado ou via flag `EXAM_WATERMARK_MODE`, posicionada fora da caixa do bloco OMR para não interferir nos 4 fiduciais/bolhas) e cotas gratuitas por hora/dia por conta (`free_tier_usage`) no Next.js para impedir uso comercial em massa automatizado.

3. **Onda 3 — Endurecimento Edge e PIN Aleatório por Prova (P3):**
   - **HMAC Real no Middleware Edge:** Implementar verificação criptográfica HMAC-SHA256 do cookie `mpmv_session` usando Web Crypto `crypto.subtle` em `apps/web/src/middleware.ts`.
   - **PIN Aleatório por Prova:** Migration `0003` adicionando `variation_pin` (4 a 6 dígitos alfanuméricos aleatórios) em `print_variations`, geração automática em `/api/exams/[id]/generate` e `/api/answer-sheets/generate`, exibição/exportação CSV-XLSX para o professor em `/correcoes/[jobId]` e suporte na RPC `get_controlled_student_result` e `/api/public/result` com fallback para `students.lookup_pin` em lotes antigos.

4. **Onda 4 — Multi-Professor, Google OAuth Web+Mobile e Provas em Grupo (P4):**
   - **Isolamento Estrito Multi-Professor:** Atualizar `supabase/migrations/0003_*.sql` substituindo policies globais por políticas RLS baseadas em `owner_email = lower(auth.jwt() ->> 'email')` em todas as tabelas; atualizar todas as funções de `apps/web/src/lib/store.ts` (SQL e JSON local) para exigir e filtrar por `ownerEmail`.
   - **Autenticação Completa Web (`/login`):** Remover o link `"É aluno? Consultar resultado da prova"` da tela `/login` (mantendo `/resultado` acessível por URL direta e QR Code); disponibilizar abas `Entrar`, `Criar Conta` e `Recuperar Senha` + botão `Entrar com o Google` via Supabase Auth PKCE (`/auth/callback`), mantendo modo local funcional quando `LOCAL_DEV_MODE=true`.
   - **Sincronização Imediata no Mobile Expo (`apps/mobile`):** Atualizar `app/(auth)/login.tsx`, `src/lib/api.ts` e `src/lib/settings.ts` para suportar login unificado, recuperação de senha e `Entrar com o Google` via `expo-web-browser`/`expo-auth-session` (`mpmv://auth/callback`) trocando para sessão autenticada compatível com Bearer/Supabase JWT sem quebrar a fila offline SQLite.
   - **Provas em Grupo de Professores:** Adicionar identificador compartilhável de grupo (`group_invite_code` e tabela `exam_collaborators`), filtro `"Minhas / Em Grupo"` em `/avaliacoes` e `/questoes`, e trava de **privacidade padrão** garantindo que questões individuais de colegas permaneçam ocultas para outros professores do grupo até que o criador ative explicitamente o compartilhamento.

Comportamento e regras: Todas as operações mutáveis exigem sessão válida de professor autenticado (`401`/`403` para não autenticados ou acesso a recursos de outro `owner_email`); `/resultado` e `/api/public/result` permanecem públicos sem conta de aluno respeitando os 4 níveis (`private`, `score_only`, `score_and_key`, `public_key`), agendamento `release_at` e credencial (`enrollment_code`, `students.lookup_pin` ou `print_variations.variation_pin`).

Qualidade e acabamento: Interface Web em PT-BR limpa e consistente com feedback visual imediato de autosave, erros inline claros, estado de carregamento ao acordar o motor PDF, confirmação explícita antes de exclusões e navegação fluida por teclado/tabs no Mobile.

Robustez e casos de borda:
- **Invariante 1 (OMR):** Leitura OMR deve atingir 100% de precisão mesmo com marca d'água horária e modo `0,5 cm` (e 1/2/4 cartões no Só Gabarito).
- **Invariante 2 (Isolamento):** Professor A nunca pode ler, editar, gerar ou excluir questões, turmas, alunos, provas ou lotes de Professor B (exceto prova explicitamente compartilhada em grupo, respeitando questões ocultas por padrão).
- **Invariante 3 (Paginação e Duplex):** Número de páginas reiniciado por variação nunca pode deslocar páginas pares do modo `duplex`.
- **Invariante 4 (Preview Retrocompatível):** `?output=png` continua retornando `image/png` da página 1; `?output=json` retorna todas as páginas até o teto configurado sem travar o cliente.
- **Invariante 5 (Integridade na Exclusão):** Excluir uma prova ou arquivar um aluno nunca pode quebrar a consulta de lotes já aplicados ou notas já corrigidas.

Limites do escopo: Não incluir geração de questões por IA, sistema de créditos/cobrança ou aplicação online de prova pelos alunos nesta refatoração.

## INTERFACES E INTERAÇÃO

- **Web (`apps/web`):** Rotas `/login` (Entrar / Criar Conta / Recuperar Senha / Google, sem link de aluno), `/auth/callback`, `/questoes` (paleta LaTeX + autocomplete de matérias + filtro Minhas/Grupo), `/turmas` (editar/excluir turma e aluno + colagem em massa), `/avaliacoes` (excluir prova + filtro grupo), `/avaliacoes/[id]` (stepper 4 etapas + upload imagem cabeçalho + preview multipágina + marca d'água/grupo), `/so-gabarito` (cabeçalho imagem + presets incluindo `0,5 cm`), `/correcoes/[jobId]` (visualização/exportação de `variation_pin` por variação) e `/resultado` (inalterado na URL pública, aceitando `variation_pin`).
- **APIs Web (`apps/web/src/app/api/**`):** `POST /api/auth/register`, `POST /api/auth/reset-password`, `DELETE /api/exams/[id]`, `PATCH|DELETE /api/classes/[id]`, `PATCH|DELETE /api/classes/[id]/students/[studentId]`, `POST|PATCH /api/exams/[id]/collaborators` e atualização de `/api/exams/[id]/generate`, `/api/answer-sheets/generate`, `/api/public/result` e cota anti-abuso.
- **Exam Engine (`services/exam-engine`):** `POST /v1/pdf/compile`, `POST /v1/pdf/preview?output=png|json`, `POST /v1/pdf/answer-sheets`, `POST /v1/omr/grade`, com suporte a `watermarkMode` / `watermarkTimestamp` e `pageNumberingPerVariation`.
- **Mobile (`apps/mobile`):** `app/(auth)/login.tsx` com E-mail/Senha, Recuperar Senha e `Entrar com o Google` via `mpmv://auth/callback`, preservando scanner OMR, fila SQLite offline e abas `Scanner`, `Fila Offline`, `Provas` e `Config`.
- **CLI Local:** `npm run dev:local` na raiz iniciando simultaneamente `exam-engine` (`.venv\Scripts\uvicorn.exe`) e `apps/web` (`next dev`).

## VERIFICAÇÃO

## Crítico independente: um subagente separado, novo a cada rodada, que vê SÓ capturas de tela da interface Web refatorada, PDFs compilados (cabeçalho em imagem, paginação por prova, marca d'água horária e Só Gabarito), recorte OMR anotado e transcrições HTTP caixa-preta de isolamento multi-professor/PIN/cotas e guia/rubrica de UX e segurança em `SPEC.md`, nunca o seu código nem o seu raciocínio. Ele recebe a lista de arquivos e a escala de severidade abaixo, e mais nada: nenhuma explicação sua sobre o que é de propósito. Entregue a ele o pacote em `trabalho/critico-rodada-N/` contendo screenshots das telas Web (`/login`, `/questoes`, `/turmas`, `/avaliacoes/[id]` em cada etapa do stepper, `/so-gabarito`, `/correcoes/[jobId]`, `/resultado`), PDFs gerados reais, imagem do recorte OMR após homografia e logs HTTP caixa-preta. Ele compara contra a referência/rubrica e devolve defeitos concretos, em ordem de prioridade. Escala: "grave" é falha de segurança/isolamento entre professores, erro de cálculo/leitura OMR, quebra de PDF/duplex/preview, crash de tela ou fluxo quebrado; "médio" é atrito de usabilidade no fluxo guiado, inconsistência visual relevante, falta de feedback de erro/loading ou borda mal tratada; "menor" é polimento estético leve ou microcopy. Itere até ele não apontar nada acima de "menor".

## Desempenho e métricas: executar benchmark automatizado local gravando tempos e tamanhos no relatório `trabalho/relatorio-verificacao.md`. Informe latência média, p99 e máxima para compilação PDF de 1 variação, preview multipágina (até 6 páginas) e leitura OMR por foto; taxa de acurácia OMR (exigido 100% com marca d'água horária + rotação 4°); tamanho máximo em KB das imagens comprimidas (exigido `<= 350 KB`); contagem exata de testes aprovados no Vitest, Pytest, Typecheck e rotas compiladas no `next build`; e resultado dos testes caixa-preta de isolamento multi-professor, PIN por variação e cotas anti-abuso.

Testes funcionais:
1. `npm run typecheck` (exit `0` em `@mpmv/core`, `@mpmv/web` e `@mpmv/mobile`).
2. `npm run test` (Vitest 100% aprovado no `@mpmv/core`).
3. `services\exam-engine\.venv\Scripts\pytest.exe services\exam-engine\tests -v` (100% aprovado incluindo cabeçalho em imagem, paginação isolada por variação, preview multipágina JSON, marca d'água horária e `test_omr_e2e.py` com 100% de acurácia).
4. `.\node_modules\.bin\pnpm.cmd --filter @mpmv/web build` (exit `0` sem erros Edge/SSR/TypeScript).
5. Script E2E caixa-preta validando registro/login, isolamento entre Professor A e Professor B, grupos com privacidade padrão, `variation_pin` em `/api/public/result`, cotas anti-abuso e `npm run dev:local`.

PRONTO QUANDO: as três verificações passarem (Crítico independente sem achados acima de `"menor"`, Desempenho e métricas dentro dos SLAs e Testes funcionais 100% aprovados). Entregue todos os commits atômicos em PT-BR na branch `main` (working tree limpo), `AGENTS.md` atualizado abaixo de `24.000` bytes, `RoadMap.md` e `HANDOFF.md` atualizados, `trabalho/relatorio-verificacao.md` e o pacote final aprovado do crítico.

AMBIENTE

SO Windows 11 (`NT 10.0.26300.0`), Node `v24.19.0`, npm `12.1.0`, `pnpm@9.15.4` local (`.\node_modules\.bin\pnpm.cmd`), Python `.venv` `3.14.7` (`services\exam-engine\.venv\Scripts\pytest.exe` e `uvicorn.exe`), Git `2.55.0`, sem Docker CLI local; instalações npm no Windows devem usar `.\node_modules\.bin\pnpm.cmd install` fora do sandbox e comandos de teste/build rodam no sandbox. Guarde scripts, evidências e pacotes do crítico em `trabalho/`, dentro desta pasta (ignorada no `.gitignore`).


---

# PARTE 2 — REFATORAÇÃO E PRONTIDÃO DE PRODUÇÃO MOBILE (ANDROID, iOS E EXPO WEB)

Construa a refatoração completa e pronta para produção do aplicativo mobile **Minha Prova Minha Vida** (`apps/mobile`), que rode em **Android e iOS (Expo React Native com Expo SDK estável mais recente compatível com o Expo Go atual + EAS Build gratuito)** e também em **Expo Web** para validação rápida no navegador: eliminar completamente quebras de runtime nativo/web (`node:crypto` no `@mpmv/core`, incompatibilidade de SDK e `expo-sqlite` no navegador), entregar um scanner OMR de sala de aula de alta confiabilidade (moldura dos 4 fiduciais, lanterna/flash, fallback de galeria/arquivo, compressão `<= 350 KB`, recorte OMR anotado e fila offline SQLite resiliente) e preparar empacotamento completo de produção (`eas.json`, ícones, splash e permissões Android/iOS). Ele precisa atingir **0 erros em `expo-doctor`, `expo export --platform all`, testes unitários, console Web e regressão Web/Engine, além de 0 achados acima de `"menor"` pelo crítico independente cego** e permitir **que qualquer professor corrija provas em segundos pelo celular em sala de aula (com ou sem internet) e libere resultados com `variationPin` sem custo de infraestrutura**.

## PRIORIDADES MOBILE (nesta ordem, quando entrarem em conflito)

1. **Confiabilidade da correção OMR/Offline:** Leitura e validação criptográfica HMAC-SHA256 do QR Code em JS puro (idêntica em Node, Hermes Android/iOS e Browser), compressão de foto `<= 350 KB`, fila offline SQLite nativa (com fallback `localStorage` no Web) e sincronização automática com retry sem perda de fotos ou duplicidade.
2. **Velocidade e UX do scanner em sala:** Fluxo de correção sem atrito com moldura visual dos 4 fiduciais, botão de flash/lanterna, fallback de galeria/arquivo, visualização imediata do recorte OMR anotado, status claro de cold start (`"Acordando motor OMR..."`), abas com ícones reais (`@expo/vector-icons`), badges de pendentes e exibição de `variationPin` na aba de Provas.
3. **Prontidão de produção Android/iOS:** Upgrade para o Expo SDK estável mais recente suportado pelo Expo Go atual da loja, isolamento seguro de dependências no monorepo sem quebrar `apps/web` (Next.js 14 + React 18.3.1), assets reais (`icon`, `adaptive-icon`, `splash`), `eas.json` (`development`, `preview` APK, `production` AAB/IPA) e permissões corretas para Google Play e App Store.
4. **Custo zero (Free Tier):** 100% compatível com Expo Go, EAS Build Free Tier, Vercel Hobby (`<= 4,5 MB` por payload), Supabase Free e `exam-engine` Docker gratuito.

## RESTRIÇÕES MOBILE

Tecnologia e dependências: Atualizar `apps/mobile` para a versão estável mais recente do **Expo SDK** disponível no npm compatível com o Expo Go atual (validada via `npx expo-doctor` com 0 erros críticos), isolando o hoisting do `pnpm` no monorepo caso o novo SDK utilize React 19, de modo a preservar `apps/web` intacto em Next.js 14 + `react@18.3.1`. Substituir `node:crypto` em `packages/core/src/exam/qrCodec.ts` por implementação **HMAC-SHA256 em JavaScript puro** (ou `@noble/hashes`) 100% livre de módulos Node.js, mantendo compatibilidade bit-a-bit com a verificação HMAC em Python (`services/exam-engine/app/qr_helper.py`). Usar `@expo/vector-icons` para ícones das abas, `expo-image-picker` para fallback de galeria/arquivo e `expo-image-manipulator` (ou Canvas no Web) para compressão `<= 350 KB`. Proibido introduzir SDKs pagos.

Origem de dados e recursos: Persistência dual obrigatória — `expo-sqlite` + `expo-file-system` no Android/iOS nativo e fallback `localStorage` no Expo Web. Comunicação autenticada via `Authorization: Bearer <token>` com `apps/web/src/app/api/**` (adicionando headers CORS configuráveis nas rotas `/api/**` do Next.js para permitir chamadas do Expo Web em desenvolvimento e origens autorizadas).

Formato de entrega: `apps/mobile` pronto para abrir imediatamente no Expo Go atual (LAN/tunnel), no Expo Web (`http://localhost:8081`) e para build de produção via `eas.json` (`development`, `preview`, `production`) com assets reais em `apps/mobile/assets/` (`icon.png`, `adaptive-icon.png`, `splash-icon.png`, `favicon.png`). Informe versão exata do Expo SDK instalado, tamanho dos bundles gerados por `expo export --platform all` (Android, iOS e Web), tamanho em KB da foto OMR comprimida e contagem de erros de console no runtime Expo Web (exigido `0`).

Engenharia e runtime: `packages/core` não pode importar `node:crypto`, `node:fs`, `node:path` nem depender de `Buffer` global ausente no Hermes. `apps/mobile/metro.config.js` deve suportar monorepo `pnpm` (`watchFolders`, `nodeModulesPaths`, `unstable_enableSymlinks` quando aplicável) e manter `blockList` ignorando `trabalho/` e `.git/`. Chamadas de rede em `apps/mobile/src/lib/api.ts` devem tratar timeout/cold start com retry idempotente e feedback amigável.

Originalidade e referências: Manter aderência total a `AGENTS.md` (abaixo de `24.000` bytes), commits atômicos em PT-BR Conventional Commits na branch `main` e artefatos de verificação em `trabalho/` (ignorado no `.gitignore`).

## ALVO MOBILE

Ambiente alvo: Produção em celulares **Android e iOS** (Expo Go atual + EAS Build APK/AAB/IPA) e testes locais no **Windows 11** (`Node v24.19.0`, `pnpm@9.15.4`, Chrome headless CDP em viewport mobile `390×844` contra Next.js `:3000` + Exam Engine `:8000`).

Metas mensuráveis (SLA):
- `npx expo-doctor`: `0` erros críticos.
- `npx expo export --platform all` (Android + iOS + Web): exit `0`, `0` erros de resolução de módulo.
- Validação QR HMAC-SHA256 em JS puro: `< 5 ms` (média/p99) com `100%` de paridade frente ao backend Python.
- Compressão de foto OMR no cliente mobile: `<= 350 KB`.
- Fluxo completo de upload + correção OMR local (Mobile -> Next.js -> Exam Engine): `< 1,5 s` (instância quente) com `100%` de acurácia.
- Runtime Expo Web (todas as 5 telas em `390×844`): `0` erros de console (`console.error` / `pageerror`) e `0` falhas HTTP inesperadas.
- Zero regressão: `pnpm -r typecheck`, `pnpm --filter @mpmv/core test`, `pytest` (`6/6`) e `next build` (`exit 0`).

## ESPECIFICAÇÃO MOBILE

Núcleo funcional:
1. **Onda M1 — Correção Estrutural do Runtime (`@mpmv/core` + Upgrade Expo SDK + Monorepo):**
   - Reescrever assinatura/verificação HMAC-SHA256 em `packages/core/src/exam/qrCodec.ts` sem `node:crypto` (JS puro / `@noble/hashes`), cobrindo testes Vitest de paridade HMAC-SHA256 + compatibilidade com Python `exam-engine`.
   - Atualizar `apps/mobile` para o Expo SDK estável mais recente compatível com o Expo Go atual da loja, ajustando isolamento no monorepo `pnpm` para não quebrar `apps/web` (`next@14.2.28`, `react@18.3.1`), e validar `metro.config.js` + `npx expo-doctor`.
   - Configurar headers CORS limpos nas rotas `/api/**` do `apps/web` (em `next.config.mjs` ou `middleware.ts`) para suportar requisições cross-origin do Expo Web (`http://localhost:8081`) e clientes mobile.

2. **Onda M2 — Scanner OMR de Sala de Aula, Fila Offline & UX Completa:**
   - **Scanner OMR (`app/(tabs)/scanner.tsx`):** Moldura visual translúcida indicando posicionamento dos 4 fiduciais OMR, botão de flash/lanterna (`enableTorch`), botão alternativo `"Escolher Foto da Galeria"` (`expo-image-picker` / input de arquivo no Web), compressão da foto para `<= 350 KB` antes do envio, estado de carregamento amigável (`"Acordando motor OMR e corrigindo..."`), exibição do **recorte OMR anotado** (`annotatedImageBase64`) após correção, vínculo rápido de aluno avulso e lançamento de nota discursiva.
   - **Navegação e Demais Telas:** Ícones reais nas 4 abas (`@expo/vector-icons`: câmera, fila com badge numérico de pendentes, provas, configurações) em `app/(tabs)/_layout.tsx`; tela `Provas` (`exams.tsx`) exibindo filtro/busca, controles de liberação e `variationPin` das variações; tela `Fila Offline` (`queue.tsx`) com status claro (`pendente`/`sincronizado`/`erro`), retry individual/em lote e compatibilidade SQLite nativo + fallback Web; tela `Login` (`(auth)/login.tsx`) e `Config` (`config.tsx`) testadas de ponta a ponta com login/cadastro/reset/Google OAuth e teste de conexão ao servidor.

3. **Onda M3 — Prontidão de Produção Android/iOS (Assets + EAS Build + Testes Unitários):**
   - Gerar assets gráficos limpos e reais em `apps/mobile/assets/` (`icon.png` 1024×1024, `adaptive-icon.png` 1024×1024, `splash-icon.png`, `favicon.png`) e vinculá-los em `apps/mobile/app.json`.
   - Criar `apps/mobile/eas.json` com perfis `development` (dev-client), `preview` (APK interno Android + simulador iOS) e `production` (AAB Google Play + IPA App Store com auto-increment).
   - Adicionar suíte de testes automatizados em `apps/mobile` cobrindo validação QR HMAC em Hermes/JS, `settings` (Web/native), fila offline e cliente API com retry.

Comportamento e regras: Sem token válido, o app redireciona para `/(auth)/login`; com token válido, abre diretamente no Scanner OMR. Em queda de rede ou falha temporária do servidor durante o scan, a foto é preservada na fila offline local sem perda e sincronizada automaticamente quando a conexão retornar.

Qualidade e acabamento: Interface limpa em PT-BR com contraste alto para uso em sala de aula, áreas de toque `>= 44 px`, feedback imediato de sucesso/erro, ícones consistentes nas abas e zero textos truncados ou sobrepostos em viewport `390×844`.

Robustez e casos de borda:
- **Invariante M1 (Paridade HMAC):** QR gerado pelo Web/Core deve validar com `100%` de sucesso tanto no app Mobile (JS puro) quanto no `exam-engine` (Python).
- **Invariante M2 (Zero Node Built-ins no Bundle Mobile):** `expo export --platform all` nunca pode falhar por `node:crypto`, `fs`, `path` ou `Buffer`.
- **Invariante M3 (Zero Regressão no Web):** Nenhuma alteração de monorepo/hoisting ou `@mpmv/core` pode quebrar `next build`, `pytest` ou os testes do `@mpmv/core`.
- **Invariante M4 (Permissão de Câmera e Fallback):** Negar permissão de câmera ou rodar no navegador sem câmera deve exibir explicação clara + botão funcional de seleção de foto da galeria/arquivo.

Limites do escopo: Não incluir edição/criação de questões ou diagramação de provas no app mobile (permanecem no painel Web).

## INTERFACES E INTERAÇÃO MOBILE

- **Rotas Expo Router (`apps/mobile/app/`):** `/(auth)/login` (Entrar / Criar Conta / Recuperar / Google OAuth `mpmv://auth/callback`), `/(tabs)/scanner` (Câmera QR+OMR, moldura 4 fiduciais, flash, galeria, recorte auditável, vínculo rápido e nota discursiva), `/(tabs)/queue` (Fila Offline SQLite/Web com badge e retry), `/(tabs)/exams` (Lotes, controle de liberação em 4 níveis e `variationPin`) e `/(tabs)/config` (URL do servidor, teste de conexão, segredo QR, logout).
- **CLI / Build:** `pnpm --filter @mpmv/mobile dev` (Expo Go), `pnpm --filter @mpmv/mobile exec expo export --platform all` (validação de bundles Android/iOS/Web), `eas build --platform android --profile preview` (APK gratuito via EAS).

## VERIFICAÇÃO MOBILE

## Crítico independente (Mobile): um subagente separado, novo a cada rodada, que vê SÓ capturas de tela reais em viewport mobile (`390×844`) de todas as telas do app (`01-mobile-login.png`, `02-mobile-scanner.png`, `03-mobile-scanner-result.png` com recorte OMR anotado, `04-mobile-queue.png`, `05-mobile-exams.png`, `06-mobile-config.png`), logs reais de `expo-doctor`, `expo export --platform all`, console do navegador (`0` erros) e transcrição E2E caixa-preta (login -> upload OMR -> nota -> liberação), nunca o seu código nem o seu raciocínio. Entregue a ele o pacote em `trabalho/critico-mobile-rodada-N/`. Escala: `"grave"` é crash de tela, erro de console/bundle, falha de autenticação/OMR/HMAC ou regressão no Web; `"médio"` é atrito de UX no scanner, ícone ausente, texto cortado/sobreposto em `390×844`, falta de feedback de loading/erro; `"menor"` é polimento estético leve ou microcopy. Itere até ele não apontar nada acima de `"menor"`.

## Desempenho e métricas (Mobile): executar script automatizado gravando `trabalho/relatorio-verificacao-mobile.md`. Informe versão exata do Expo SDK, tamanho dos bundles Android/iOS/Web (`expo export`), latência média/p99/máx da validação QR HMAC em JS puro e do upload+correção OMR, tamanho máximo em KB da foto comprimida (`<= 350 KB`), contagem de erros de console no runtime Expo Web (`0`), e contagem exata de testes aprovados (`expo-doctor`, `typecheck`, Vitest, testes mobile, Pytest e `next build`).

Testes funcionais (Mobile + Regressão):
1. `npx expo-doctor` em `apps/mobile` (`0` erros críticos).
2. `npx expo export --platform all` em `apps/mobile` (exit `0`, gerando bundles Android, iOS e Web sem erros).
3. `.\node_modules\.bin\pnpm.cmd -r typecheck` (exit `0` nos 3 pacotes).
4. `.\node_modules\.bin\pnpm.cmd --filter @mpmv/core test` (Vitest 100% aprovado, incluindo paridade HMAC JS puro).
5. Testes automatizados do `apps/mobile` (QR HMAC, settings, fila offline, API client) 100% aprovados.
6. `services\exam-engine\.venv\Scripts\pytest.exe services\exam-engine\tests -v` (100% aprovado) e `.\node_modules\.bin\pnpm.cmd --filter @mpmv/web build` (exit `0`).
7. Script E2E real (`trabalho/run_mobile_verification.mjs`) subindo `exam-engine` (`:8000`) + `apps/web` (`:3000`) + `apps/mobile` Expo Web (`:8081`) e validando login, scanner/upload OMR, recorte anotado, aba Provas/Fila/Config e `0` erros de console via Chrome headless CDP (`390×844`).

PRONTO QUANDO: as três verificações passarem (Crítico independente mobile sem achados acima de `"menor"`, Desempenho e métricas dentro dos SLAs e Testes funcionais Mobile + Regressão 100% aprovados). Entregue todos os commits atômicos em PT-BR na branch `main` (working tree limpo), `AGENTS.md` atualizado abaixo de `24.000` bytes, `HANDOFF.md` atualizado, `trabalho/relatorio-verificacao-mobile.md` e o pacote final aprovado do crítico mobile.

AMBIENTE MOBILE

SO Windows 11 (`NT 10.0.26300.0`), Node `v24.19.0`, `pnpm@9.15.4` local (`.\node_modules\.bin\pnpm.cmd`), Python `.venv` `3.14.7`, Chrome headless CDP para viewport mobile `390×844`, Git `2.55.0`. Instalações `pnpm` rodam com `BypassSandbox: true`; guarde scripts, evidências e pacotes do crítico em `trabalho/`.

---

# Parte 3 — Experiência Escolar Zero-Config (Web + Mobile + Vercel)

Refatore toda a camada de interface, mensagens e conectividade de **Minha Prova Minha Vida** (`apps/web` em Next.js 14 e `apps/mobile` em Expo SDK 58 para Android, iOS e Expo Web) para **linguagem 100% escolar e conexão automática invisível com o servidor na Vercel**. O produto precisa atingir simplicidade de uso equivalente a aplicativos educacionais de massa (como Google Sala de Aula / Kahoot), permitindo que qualquer professor — sem nenhum conhecimento técnico de servidores, URLs, chaves criptográficas ou siglas de engenharia — baixe o aplicativo, entre apenas com e-mail/senha ou Google e crie, imprima e corrija provas de ponta a ponta sem configurar nada.

## PRIORIDADES — EXPERIÊNCIA ESCOLAR (nesta ordem, quando entrarem em conflito)

1. **Confiabilidade OMR / Offline / PDF sem regressões:** Preservar `100%` da acurácia de leitura, fila offline, compressão `<= 350 KB`, paginação PDF e todas as APIs/contratos existentes.
2. **Simplicidade zero-config para o professor:** Zero termos técnicos de engenharia, zero URLs de servidor visíveis e zero campos de segredo/chave nas telas do professor.
3. **Conexão transparente com a Vercel em produção (e detecção local automática em dev):** O build de produção aponta sozinho para a URL oficial da Vercel (`EXPO_PUBLIC_APP_URL` em `eas.json`) e sincroniza silenciosamente a chave de validação do QR Code após o login autenticado.
4. **Polimento visual e clareza didática:** Microcopy direta em português escolar, botões e alertas autoexplicativos, e consistência terminológica entre Web e Mobile.

## RESTRIÇÕES — EXPERIÊNCIA ESCOLAR

Tecnologia e dependências: Manter a stack atual do monorepo (`packages/core`, `apps/web` em Next.js `14.2.28` + React `18.3.1`, `apps/mobile` em Expo SDK `58.1.1` + React `19.3.0` + RN `0.88.1` isolados via `.npmrc`, `services/exam-engine` Python/FastAPI/Typst/OpenCV). Não adicionar bibliotecas pesadas nem alterar schema do banco de dados ou URLs internas das rotas (`/api/*`, `/questoes`, `/turmas`, `/avaliacoes`, `/so-gabarito`, `/correcoes`, `/resultado`).

Origem de dados e recursos:
- **Endereço do servidor (`apps/mobile/src/lib/settings.ts`):**
  - Em **produção (`!__DEV__`)**: usar automaticamente `process.env.EXPO_PUBLIC_APP_URL` embutida no build EAS (`eas.json` com placeholder configurável ex.: `https://minha-prova-minha-vida.vercel.app`), sem jamais pedir URL ao professor.
  - Em **desenvolvimento local (`__DEV__` ou Expo Web local)**: detectar automaticamente o servidor local via `EXPO_PUBLIC_APP_URL`, `Constants.expoConfig?.hostUri` (derivando `http://<IP-LAN>:3000` automaticamente no Expo Go) ou `window.location.hostname` no Web (`http://<host>:3000`).
  - **Menu oculto de desenvolvedor (escape hatch):** 5 toques consecutivos na versão do aplicativo na aba `Conta` revelam um modal/seção oculta de diagnóstico onde desenvolvedores podem sobrescrever temporariamente o endereço do servidor de teste ou restaurar o padrão da Vercel. Professores comuns nunca veem esse campo.
- **Chave de validação dos QR Codes (invisível ao professor):**
  - Remover totalmente o campo `"Segredo HMAC-SHA256 dos QR Codes"` da UI mobile.
  - Endpoints autenticados de sessão do professor (`/api/auth/login`, `/api/auth/register` e `/api/auth/me` em `apps/web`) passam a retornar `qrVerificationKey` (valor interno do `QR_HMAC_SECRET` do servidor) exclusivamente para professores autenticados; o app mobile salva essa chave silenciosamente no armazenamento local (`SQLite` nativo / `localStorage` Web) no login/boot para validar QR Codes offline em `< 5 ms`, com fallback interno em `EXPO_PUBLIC_QR_HMAC_SECRET`.

Formato de entrega: Commits atômicos em PT-BR na branch `main` (working tree limpo), `eas.json` preparado com `EXPO_PUBLIC_APP_URL` nos perfis `preview`/`production`, e relatórios/evidências salvos em `trabalho/`. Informe contagem de termos técnicos proibidos nas telas renderizadas (`0`), contagem de campos técnicos no Login/Conta mobile (`0`), e tamanho/status dos builds Web e Mobile.

Engenharia e runtime: Preservar `100%` dos contratos internos de API, autenticação (cookie HttpOnly + Bearer + Google OAuth PKCE), RLS por `owner_email`, CORS positivo/negativo em `apps/web/src/middleware.ts`, compressão automática `<= 350 KB` e validação HMAC-SHA256 em JS puro.

Originalidade e referências: Seguir a régua de clareza escolar do **Dicionário Escolar Unificado** definido abaixo em 100% dos arquivos de interface (`apps/web/src/app/**`, `apps/web/src/components/**`, `apps/mobile/app/**` e mensagens de erro em `apps/mobile/src/lib/**`).

## ALVO — EXPERIÊNCIA ESCOLAR

Ambiente alvo: Painel Web em navegadores desktop/mobile modernos (hospedado na **Vercel** em produção e `localhost:3000` em testes) e App Mobile Android/iOS/Expo Web (`390×844`), integrados ao motor PDF/OMR.

Metas mensuráveis (SLA):
- **Zero Jargão Técnico na Interface:** `0` ocorrências de termos técnicos proibidos (`OMR`, `Homografia`, `fiduciais`, `HMAC`, `SHA-256`, `SQLite`, `localStorage`, `TipTap`, `LaTeX`, `HTTP 4xx/5xx`, `NEXT_PUBLIC_`, `EXPO_PUBLIC_`, `URL do Servidor`, `URL Base`, `API Web`, `Segredo HMAC`, `cold start`, `Duplex`, `payload`, tamanho técnico em `KB`) em qualquer texto visível ao professor nas telas renderizadas Web e Mobile.
- **Zero Configuração Técnica no Mobile:** `0` campos de URL ou segredo no Login e na tela `Conta` em modo normal.
- **SLAs Técnicos Mantidos:** QR HMAC JS puro `< 5 ms`, compressão de foto `<= 350 KB`, correção ponta a ponta `< 1.500 ms` com `100%` de acurácia, `0` erros de console e `0` exceções não tratadas.

## ESPECIFICAÇÃO — EXPERIÊNCIA ESCOLAR

Núcleo funcional (em 3 ondas):

1. **Onda U1 — Conectividade Zero-Config Vercel + Sincronização Invisível da Chave QR:**
   - Atualizar `apps/web/src/app/api/auth/{login,register,me}/route.ts` para incluir `qrVerificationKey` na resposta autenticada do professor.
   - Atualizar `apps/mobile/src/lib/settings.ts` com resolução automática de servidor (`resolveDefaultApiBaseUrl()` usando `EXPO_PUBLIC_APP_URL` em produção, `expo-constants` `hostUri` em Expo Go local e `window.location.hostname` em Expo Web), mais persistência de override apenas quando ativado pelo menu oculto de desenvolvedor.
   - Atualizar `apps/mobile/src/lib/api.ts` para consumir e salvar automaticamente `qrVerificationKey` no login/cadastro/`testServerConnection` e traduzir todos os erros de rede/HTTP em mensagens humanas amigáveis em português escolar (ex.: `"O sistema está iniciando, aguarde alguns segundos..."`, `"Sem conexão com a internet."`, `"Não foi possível concluir agora. Tente novamente."`).
   - Atualizar `apps/mobile/eas.json` com `env.EXPO_PUBLIC_APP_URL` configurado nos perfis `preview` e `production`.

2. **Onda U2 — Redesenho Zero-Config e Linguagem Escolar no App Mobile (`apps/mobile`):**
   - **Login (`app/(auth)/login.tsx`):** Remover completamente o campo `"URL do Servidor Web"`. Exibir apenas abas `Entrar / Criar Conta / Recuperar`, campos `E-mail`, `Senha` (com ícone de exibir/ocultar), `Nome` (no cadastro), botão `Entrar` e `Entrar com o Google` (mensagem amigável caso OAuth não esteja habilitado, sem citar `EXPO_PUBLIC_SUPABASE_URL`).
   - **Corretor por Câmera (`app/(tabs)/scanner.tsx`):** Renomear título/aba para **`Corrigir`** / **`Corretor de Provas`**. Substituir jargões:
     - `"Scanner OMR (Upload de Foto / Galeria)"` → **`Corrigir por Foto da Galeria`**
     - `"Alinhe os 4 quadrados fiduciais dentro da moldura"` → **`Enquadre os 4 quadrados pretos dos cantos da folha`**
     - `"Recorte OMR Auditável (Homografia)"` → **`Conferência das Marcações`**
     - `"Foto: 329.7 KB (<= 350 KB)"` / `"Última foto: 329.7 KB"` → **`Foto pronta para envio`** (sem exibir `KB`)
     - `"Acordando motor OMR e corrigindo..."` → **`Corrigindo cartão-resposta...`**
     - `"Modo Offline (SQLite)"` → **`Sem internet (salvo no celular)`**
     - `"Lote para correção por foto:"` → **`Qual prova você vai corrigir?`**
     - Modal `"Vínculo de Aluno & Discursiva"` → **`Identificar Aluno e Nota Discursiva`**
   - **Fila de Envio (`app/(tabs)/queue.tsx`):** Renomear título/aba para **`Envios`** / **`Fila de Envio`**; explicar claramente: `"Fotos tiradas sem internet ficam guardadas aqui e são enviadas automaticamente quando a conexão voltar."`
   - **Provas (`app/(tabs)/exams.tsx`):** Renomear para **`Provas`** / **`Provas e Notas`**; trocar `"variações"` por **`modelos`** (ex.: `2 modelos · 1 corrigida`), `"Código do lote"` por **`Código da prova`**, `"Ver PINs"` por **`Ver Códigos dos Alunos`**.
   - **Conta (`app/(tabs)/config.tsx` e `_layout.tsx`):** Renomear última aba de `Config` para **`Conta`** (`Minha Conta`). Remover completamente os campos `URL Base da API Web` e `Segredo HMAC-SHA256 dos QR Codes`, além do texto `Web localStorage (Preview)` / `SQLite Nativo`. Exibir apenas: nome/e-mail conectado, status simples (`Conectado` / `Sem internet — fotos salvas no aparelho`), botão **`Verificar Conexão`**, botão **`Sair da Conta`** e rodapé discreto com versão do app (ex.: `Versão 1.0`). **5 toques** na versão abrem o painel oculto de desenvolvedor (com campo de URL de teste + botão restaurar padrão).

3. **Onda U3 — Linguagem 100% Escolar em Todo o Painel Web e Portal do Aluno (`apps/web`):**
   - Revisar todos os textos visíveis em `apps/web/src/components/**` e `apps/web/src/app/**` (`/login`, `/questoes`, `/turmas`, `/avaliacoes`, `/avaliacoes/[id]`, `/so-gabarito`, `/correcoes`, `/correcoes/[jobId]`, `/resultado`):
     - Aplicar o **Dicionário Escolar Unificado**:
       - `OMR` / `Scanner OMR` / `cartões OMR` → **`Correção Automática`** / **`Cartão-Resposta`**
       - `Homografia` / `Recorte OMR` → **`Conferência das Marcações`**
       - `Fiduciais` → **`Marcas dos cantos da folha`**
       - `TipTap + $LaTeX$` / `LaTeX` → **`Fórmulas Matemáticas`** (mantendo intactos todos os botões visuais de fração, raiz, potência, matriz e símbolos com rótulos em português simples)
       - `Duplex` → **`Impressão Frente e Verso`**
       - `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` → mensagem humana simples (`"O login com Google não está disponível neste ambiente. Use seu e-mail e senha acima."`)
       - `KB` / `<= 350 KB` → **`Imagem otimizada automaticamente`**
       - `Lote` → **`Prova Aplicada`** (ou **`Aplicação`**)
       - `Variação` → **`Modelo da Prova`**
       - `Preview` → **`Pré-visualização`**
       - Mensagens de erro `HTTP` / técnicas → mensagens claras para professores.
     - **Preservar os nomes dos 5 modos de impressão** (`Padrão 2 Colunas`, `Padrão 1 Coluna`, `Econômico`, `Ultra-Compacto`, `Acessibilidade`), enriquecendo-os com descrições diretas de sala de aula (ex.: `Ultra-Compacto — margens mínimas de 0,5 cm para economizar papel`).

Comportamento e regras: Toda lógica funcional (compilação PDF, 5 presets, distribuição de notas com cadeado, embaralhamento, QR HMAC, leitura OMR, fila offline, vínculo avulso, nota discursiva, 4 níveis de liberação e consulta do aluno por matrícula/PIN) permanece idêntica em comportamento, mudando apenas a clareza da comunicação e a automação da conexão.

Qualidade e acabamento: Todo professor leigo consegue entender qualquer tela em menos de 5 segundos sem consultar manual técnico. Nenhuma sigla de programação, variável de ambiente, protocolo de rede ou detalhe de armazenamento interno aparece na interface normal.

Robustez e casos de borda:
- **Invariante U1 (Zero Jargão):** Scanner automatizado sobre o `document.body.innerText` de todas as telas Web e Mobile renderizadas deve retornar `0` violações da lista de termos técnicos proibidos.
- **Invariante U2 (Zero-Config Login):** A tela de login mobile renderiza exatamente 2 inputs no modo `Entrar` (`E-mail` e `Senha`) e nenhum input de URL; a aba `Conta` renderiza `0` inputs visíveis por padrão.
- **Invariante U3 (Chave QR Automática):** Após login autenticado, o app mobile recebe e salva `qrVerificationKey` automaticamente e valida QR Codes offline com `100%` de paridade sem nunca expor o segredo na tela.
- **Invariante U4 (Menu Oculto de Desenvolvedor):** O painel oculto só abre após 5 toques na versão do app em `Conta` e permite restaurar a URL padrão com 1 clique.

Limites do escopo: Não alterar rotas URL, estrutura do banco PostgreSQL, motor Python `services/exam-engine` nem nomes internos de campos JSON já consumidos pelas APIs (apenas adicionar o campo opcional `qrVerificationKey` nas respostas autenticadas de auth).

## INTERFACES E INTERAÇÃO — EXPERIÊNCIA ESCOLAR

- **App Mobile (`apps/mobile`):** Login limpo (E-mail + Senha + Google) → 4 abas intuitivas: **`Corrigir`**, **`Envios`** (com badge de pendentes), **`Provas`** e **`Conta`** (com menu oculto de desenvolvedor via 5 toques na versão).
- **Painel Web (`apps/web`):** Navegação e páginas existentes (`/login`, `/questoes`, `/turmas`, `/avaliacoes`, `/avaliacoes/[id]`, `/so-gabarito`, `/correcoes`, `/correcoes/[jobId]`, `/resultado`) com textos 100% em linguagem escolar.

## VERIFICAÇÃO — EXPERIÊNCIA ESCOLAR

## Crítico independente (Persona Professor Leigo — Web + Mobile): um subagente separado, novo a cada rodada, atuando como **professor de escola sem conhecimento técnico**, que vê SÓ capturas de tela reais de TODAS as telas Web (Login, Questões, Turmas, Avaliações/Montador, Só Gabarito, Correções, Portal do Aluno `/resultado`) e TODAS as telas Mobile (`390×844`: Login sem URL, Corrigir, Conferência das Marcações, Identificar Aluno/Discursiva, Fila de Envio pendente/sincronizada/vazia, Provas com códigos dos alunos e Conta sem URL/segredo), mais o relatório do scanner automático de jargões e os logs brutos de testes, nunca o código-fonte nem o raciocínio. Entregue a ele o pacote em `trabalho/critico-escolar-rodada-N/`. Escala: `"grave"` é qualquer campo de URL/segredo exposto ao professor, termo técnico bloqueado visível na tela, erro de console/funcional ou regressão de OMR/PDF/Offline; `"médio"` é frase confusa/técnica para um professor comum, texto truncado/desalinhado ou inconsistência entre Web e Mobile; `"menor"` é ajuste fino de microcopy. Itere até ele não apontar nada acima de `"menor"`.

## Desempenho e métricas (Experiência Escolar): executar verificação automatizada gravando `trabalho/relatorio-verificacao-escolar.md`. Informe contagem de violações do scanner de jargões em Web + Mobile (`0`), contagem de campos técnicos visíveis no Login/Conta mobile (`0`), verificação da sincronização automática de `qrVerificationKey` no login, latências QR (`< 5 ms`) e OMR E2E (`< 1.500 ms`), acurácia OMR (`100%`), erros de console (`0`) e resultados das suítes (`expo-doctor`, `expo export --platform all`, `typecheck`, `@mpmv/core`, `@mpmv/mobile`, `pytest`, `next build`).

Testes funcionais (Experiência Escolar + Regressão):
1. Scanner automatizado de zero jargão técnico passando em todas as telas renderizadas Web e Mobile (`0` violações).
2. Teste E2E Mobile (`trabalho/run_mobile_verification.mjs`) atualizado provando: login sem digitar URL, recebimento automático de `qrVerificationKey`, correção com compressão `<= 350 KB`, modal de aluno/discursiva, fila offline completa (badge `1` -> sincronizada -> limpa), troca de liberação, aba `Conta` sem URL/segredo e abertura do menu oculto após 5 toques na versão.
3. Teste E2E Web capturando todas as páginas principais (`/login`, `/questoes`, `/turmas`, `/avaliacoes/[id]`, `/so-gabarito`, `/correcoes/[jobId]`, `/resultado`) com `0` erros de console e `0` jargões técnicos.
4. Regressão completa: `npx --yes expo-doctor` (`20/20`), `expo export --platform all`, `pnpm -r typecheck` (`3/3`), `@mpmv/core test` (`13/13`), `@mpmv/mobile test` (incluindo testes da detecção automática de servidor e chave QR), `pytest` (`6/6`) e `next build`.

PRONTO QUANDO: as três verificações passarem (Crítico independente persona professor com `0 grave` e `0 médio`, Scanner de jargões com `0` violações + SLAs mantidos, e Testes funcionais Web + Mobile + Regressão 100% aprovados). Entregue commits atômicos em PT-BR na branch `main` (working tree limpo), `AGENTS.md` (< `24.000` bytes) e `HANDOFF.md` atualizados, `trabalho/relatorio-verificacao-escolar.md` e o pacote final aprovado do crítico.

AMBIENTE — EXPERIÊNCIA ESCOLAR

SO Windows 11 (`NT 10.0.26300.0`), Node `v24.19.0`, `pnpm@9.15.4`, Python `.venv` `3.14.7`, Chrome headless CDP (Desktop `1280×800` para Web e Mobile `390×844` para Expo Web), Git `2.55.0`. Guarde scripts, evidências e pacotes do crítico em `trabalho/`.
