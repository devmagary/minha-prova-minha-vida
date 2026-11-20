# Handoff Operacional — Minha Prova Minha Vida

Documento de continuidade técnica baseado no `AGENTS.md`, no histórico de commits da branch `main` e no estado atual do repositório após a conclusão das Fases 0 a 5.

---

## 1. Estado Atual e Último Ponto de Controle

As Fases 0 a 5 definidas no `AGENTS.md` estão concluídas e commitadas na branch `main` até o commit `5478687`, entregando:

* Governança e 12 skills instaladas via `find-skills` em `.agents/skills/` nos commits `ab928b5` e `f8631d3`.
* Monorepo `pnpm` com Turborepo, pacote compartilhado `@mpmv/core` em `packages/core` e migrations PostgreSQL com RLS e `docker-compose.yml` nos commits `5150458` e `ea1e186`.
* Microserviço Python FastAPI + Typst + OpenCV + ZXing em `services/exam-engine` com os 5 modos de impressão incluindo `ultra_compact` de `0,5 cm`, duplex automático, modo Só Gabarito e scanner OMR com QR HMAC nos commits `85cd88a` e `a662062`.
* Aplicação Web Next.js 14 App Router em `apps/web` com allowlist de login, banco privado TipTap + KaTeX, importação CSV/XLSX de turmas, montador com Nota Alvo e cadeado, preview PNG, upload OMR com recorte auditável, exportação CSV/XLSX e portal público `/resultado` no commit `ae3fdae`.
* Aplicativo móvel Expo SDK 52 para Android e iOS em `apps/mobile` com leitura QR em tempo real via `CameraView`, fila offline SQLite com auto-sincronização via `NetInfo`, vínculo rápido de alunos, nota discursiva e controle de liberação no commit `5478687`.

As verificações executadas após o código da Fase 5 comprovaram `npm run typecheck` aprovado com 4 tarefas bem-sucedidas, `npm run test` com 13 testes aprovados em 3 arquivos Vitest no `@mpmv/core`, `services\exam-engine\.venv\Scripts\pytest.exe services\exam-engine\tests -v` com 4 testes aprovados de PDF e OMR, e `.\node_modules\.bin\pnpm.cmd --filter @mpmv/web build` compilando 15 rotas no Next.js.

O cenário atual contempla uma nova lista de 14 evoluções priorizadas por dificuldade técnica e risco de produção no arquivo `RoadMap.md`, cujo início de codificação depende apenas da finalização do versionamento documental. Em ambiente Windows local, devido ao Docker Desktop estar inativo, o motor Python roda pelo `.venv` local e a aplicação Web utiliza fallback automático persistente em `apps/web/.local-storage/mpmv-data.json` sempre que `DATABASE_URL` não está acessível.

---

## 2. Arquivos, Camadas e Contexto Ativo

O foco imediato de retomada concentra-se nos artefatos que sustentam a Onda 1 do `RoadMap.md` e os pontos críticos mapeados para as ondas seguintes:

* **Governança e fila de trabalho:** `AGENTS.md`, com `12.738` bytes dentro do limite de `24.000` bytes, e `RoadMap.md`.
* **Interface Web alvo da Onda 1 em `apps/web`:** `src/app/avaliacoes/[id]/page.tsx`, `src/app/so-gabarito/page.tsx`, `src/app/api/answer-sheets/generate/route.ts`, `src/app/questoes/page.tsx`, `src/components/RichTextEditor.tsx`, `src/components/MathPreview.tsx`, `src/app/turmas/page.tsx`, `src/app/api/classes/[id]/students/route.ts` e `src/lib/store.ts`.
* **Camadas de referência para as Ondas 2 a 4:** `services/exam-engine/app/pdf/typst_builder.py`, `services/exam-engine/app/pdf/richtext_to_typst.py`, `services/exam-engine/app/pdf/omr_geometry.py`, `services/exam-engine/app/omr/scanner.py`, `services/exam-engine/app/main.py`, `apps/web/src/middleware.ts`, `apps/web/src/lib/auth.ts`, `apps/web/src/app/login/page.tsx`, `apps/web/src/app/api/exams/[id]/route.ts`, `apps/web/src/app/api/public/result/route.ts`, `supabase/migrations/0001_initial_schema.sql` e `supabase/migrations/0002_supabase_auth_allowlist.sql`.

Premissas técnicas do sistema que precisam ser respeitadas ou revisadas:
* `react` e `react-dom` permanecem fixados em `18.3.1` em `apps/web` e `apps/mobile` para preservar compatibilidade no monorepo hoisted com Expo SDK 52.
* Instalações npm no Windows exigem `.\node_modules\.bin\pnpm.cmd` ou `npx pnpm@9.15.4` fora do sandbox por restrição de rede e shim local.
* `apps/web/src/middleware.ts` executa em Edge Runtime e não pode importar `node:crypto`.
* As coordenadas normalizadas em `services/exam-engine/app/pdf/omr_geometry.py` governam tanto a renderização SVG do Typst quanto a leitura OpenCV em `scanner.py`, exigindo revalidação de `test_omr_e2e.py` sempre que houver alteração em margens de Só Gabarito ou sobreposição de marca d'água.
* A premissa do `AGENTS.md` de painel fechado exclusivo para um único professor entra em conflito direto com os itens de cadastro aberto, Entrar com o Google e colaboração entre professores da Onda 4, devendo ser formalmente atualizada antes dessa fase.

---

## 3. Pendências, Bloqueios e Riscos

* **Pendências Funcionais:** Todos os 14 itens organizados nas Faixas P1 a P4 do `RoadMap.md` permanecem abertos para execução incremental das Ondas 1 a 4.
* **Principais Riscos de Regressão em Produção:**
  1. **Exposição cruzada de dados ao abrir autenticação:** Em `supabase/migrations/0002_supabase_auth_allowlist.sql`, todas as políticas RLS usam `private.is_allowed_teacher()` sem verificar `owner_email`, e em `apps/web/src/lib/store.ts` as consultas SQL e locais não filtram registros por proprietário. Habilitar registro de novos professores ou login com Google antes de reescrever queries e RLS por `owner_email` causará vazamento e alteração indevida de dados entre contas.
  2. **Validação parcial no Middleware Edge:** A função `hasValidLocalCookieEdge` em `apps/web/src/middleware.ts` decodifica apenas a expiração do token em base64url sem verificar a assinatura HMAC com Web Crypto `crypto.subtle`. Embora as rotas de API validem criptograficamente em Node, o middleware deve verificar a assinatura completa para proteção das páginas SSR.
  3. **Quebra de numeração duplex e contrato de preview no PDF:** Alterar `counter(page)` em `services/exam-engine/app/pdf/typst_builder.py` sem respeitar `#pagebreak(to: "odd")` e o modo de gabarito em folha separada pode quebrar o espaçamento frente e verso; modificar o formato binário de `/v1/pdf/preview?output=png` em `main.py` sem preservar retrocompatibilidade quebrará a suíte `test_pdf.py`.
  4. **Degradação do scanner OMR por marca d'água:** Uma marca d'água horária escura ou sobreposta aos fiduciais quadrados, QR Code ou bolhas compromete o limiar adaptativo em `scanner.py`.
  5. **Fallback de exclusão de provas e PIN por variação:** Remover uma prova já aplicada faz a RPC `get_controlled_student_result` depender exclusivamente de `print_jobs.release_level`, e introduzir PIN aleatório por prova exige manter fallback para provas antigas cujo PIN está em `students.lookup_pin`.
* **Bloqueios e Decisões Técnicas Necessárias Antes de Codar a Onda 4:**
  * Não existe `.env` na raiz nem Docker Desktop em execução nesta estação Windows, impedindo testes integrados reais contra PostgreSQL 16 e Supabase Auth enquanto o daemon Docker ou um projeto Supabase de homologação não forem conectados.
  * É necessário definir antes da Onda 4 se o login com Google aceitará apenas professores listados na `teacher_allowlist` com dados isolados por `owner_email` ou se abrirá cadastro público isolado por usuário com controle de licença ou uso.

---

## 4. Próxima Ação Imediata e Critério de Conclusão

A primeira ação técnica imediata conforme a nova classificação de prioridade é concluir a entrega do primeiro item da **Faixa P1**: **suporte completo na interface Web para cabeçalho em formato de imagem**, aproveitando `customHeaderBase64` já implementado no motor Typst.

1. **Escopo exato da próxima entrega:**
   * Adicionar upload de imagem, pré-visualização em miniatura, validação de tamanho máximo e botão de remoção vinculados a `headerConfig.customHeaderBase64` na seção de cabeçalho de `apps/web/src/app/avaliacoes/[id]/page.tsx`.
   * Expor o mesmo seletor opcional de imagem de cabeçalho em `apps/web/src/app/so-gabarito/page.tsx` e repassar `header.customHeaderBase64` em `apps/web/src/app/api/answer-sheets/generate/route.ts`.
   * Garantir na suíte Python que a compilação de prova e de Só Gabarito com `customHeaderBase64` renderize sem erro no `_build_header_typst`.
2. **Comandos obrigatórios antes do commit atômico em PT-BR:**
   * `npm run typecheck` com resultado `0` em `@mpmv/core`, `@mpmv/web` e `@mpmv/mobile`.
   * `npm run test` com todas as suítes Vitest aprovadas no `@mpmv/core`.
   * `.\node_modules\.bin\pnpm.cmd --filter @mpmv/web build` concluído com código de saída `0` e compilação limpa de todas as rotas Next.js.
   * `services\exam-engine\.venv\Scripts\pytest.exe services\exam-engine\tests -v` com `0` falhas incluindo novo teste de compilação com cabeçalho em imagem.
   * Conferência do tamanho do `AGENTS.md` abaixo de `24.000` bytes caso novas referências sejam adicionadas, seguida de `git status` limpo após commit no formato `feat(web): adiciona upload de cabecalho em imagem no montador e so gabarito`.
3. **Critério objetivo de conclusão da etapa:** Upload, preview, limpeza e persistência de `customHeaderBase64` operacionais nas telas de avaliação e Só Gabarito, compilação validada no `exam-engine`, todas as checagens acima passando com saída `0` e branch `main` sem arquivos modificados ou não rastreados pendentes após o commit.
