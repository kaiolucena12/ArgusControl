# Argus Control
Painel central da Argus IT — versão inicial funcional com Supabase Auth, cadastro, licenças, financeiro manual, histórico e exportação de configuração. Não contém o código do Argus Beauty nem provisionamento automático de projetos externos.

## Rodar no VS Code
1. Extraia o ZIP e abra a pasta no VS Code. Use Node.js 22 ou versão LTS compatível.
2. Execute `npm install`.
3. Crie um projeto Supabase central da Argus. No SQL Editor, execute `supabase/schema.sql` uma única vez.
4. Em Authentication > Users, crie seu usuário com senha. Desative cadastro público se não for necessário. No SQL Editor, execute `insert into public.admins(user_id) select id from auth.users where email='SEU_EMAIL';` substituindo pelo e-mail real.
5. Copie `.env.example` para `.env.local`. Preencha VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY com URL e chave anon/publishable do projeto central. Nunca use service_role em variável VITE_.
6. Execute `npm run dev` e abra a URL indicada (normalmente http://localhost:5173). A API serverless não roda no Vite puro; para testar localmente use ambiente serverless compatível, por exemplo Vercel CLI com autorização.
7. Para trocar logo substitua `public/logo.svg`. As páginas estão separadas em `src/pages`.

## Publicação
Use hospedagem que permita uso comercial; Vercel Hobby não é destinado a uso comercial. Para Vercel em plano compatível, importe o repositório, framework Vite, build `npm run build`, saída `dist`. Configure as quatro variáveis de `.env.example` no painel de ambiente. SUPABASE_SERVICE_ROLE_KEY é exclusiva do servidor, nunca pública. SUPABASE_URL aponta para o mesmo projeto central. Faça redeploy. Não envie .env ao GitHub.

## Fluxo de novo cliente
Cadastre a empresa, abra Licenças e gere sua chave (copie imediatamente; renovar invalida a anterior). Em Implantações, baixe o JSON da identidade visual. Utilize o mesmo repositório modelo Argus Beauty, configure o projeto Supabase individual e execute as migrations do Beauty, configure as variáveis de ambiente do cliente e publique. A integração automática com APIs externas e aplicação de migrations do Beauty são etapas futuras: dependem do código Beauty e da autorização das contas.

## Bloqueio de acesso
No backend do cliente configure ARGUS_CONTROL_URL, ARGUS_CLIENT_ID e ARGUS_LICENSE_KEY. Copie `integration/license-check.mjs` para o backend e chame requireLicense antes das operações protegidas. A API central responde active false quando suspenso. Bloqueie acesso direto ao banco que contorne o backend (RLS e privilégios). Não confie apenas em telas do React; não coloque a chave no frontend. O exemplo falha fechado quando o controle está indisponível, portanto considere uma política de tolerância assinada e monitoramento antes de produção. O painel sozinho não bloqueia clientes ainda não integrados. Teste acesso já autenticado, leitura, gravação e indisponibilidade. Clientes com controle integral do código/infraestrutura podem remover a integração. Não exclua dados por inadimplência; defina regras contratuais e acesso/exportação apropriados.

## Financeiro
Pagamentos manuais por competência, sem integração bancária. Registrar pagamento não libera automaticamente; faça em Licenças. Atraso exibido considera apenas a competência atual, não saldos anteriores. Histórico registra alterações de licença e renovação de chave. Versão é informativa, não executa deploy. Antes de produção: teste RLS, backups, limites e segurança, implemente rate limiting e monitore a API.
