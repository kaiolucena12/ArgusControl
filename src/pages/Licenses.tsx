
import { useEffect, useRef, useState } from "react";
import { db } from "../lib/db";
import type { Client } from "../lib/db";

type Props = {
  clients: Client[];
  reload: () => Promise<void>;
  notify: (s: string) => void;
};

export default function Licenses({
  clients,
  reload,
  notify,
}: Props) {
  const [licenses, setLicenses] = useState<
    Record<string, boolean>
  >({});

  const [selected, setSelected] =
    useState<Client | null>(null);

  const [confirmation, setConfirmation] =
    useState("");

  const [accepted, setAccepted] =
    useState(false);

  const [busy, setBusy] = useState(false);

  const [newKey, setNewKey] = useState("");

  const [syncingId, setSyncingId] =
    useState<string | null>(null);

  const [syncStatus, setSyncStatus] = useState<
    Record<string, "success" | "error">
  >({});

  const operation = useRef(false);

  // Identificar clientes com integração de banco

  function hasBankIntegration(client: Client) {
    return client.slug === "alicias-makeup";
  }

  // Verificar licenças existentes

  useEffect(() => {
    let mounted = true;

    async function loadLicenses() {
      const results = await Promise.all(
        clients.map(async (client) => {
          const result = await db.rpc(
            "has_license",
            {
              p_client: client.id,
            }
          );

          return {
            id: client.id,
            exists: result.error
              ? undefined
              : Boolean(result.data),
          };
        })
      );

      const values: Record<string, boolean> = {};

      results.forEach((item) => {
        if (item.exists !== undefined) {
          values[item.id] = item.exists;
        }
      });

      if (mounted) {
        setLicenses(values);
      }
    }

    loadLicenses();

    return () => {
      mounted = false;
    };
  }, [clients]);

  // Solicitar sincronização do banco

  async function requestSync(
    client: Client,
    accessToken: string,
    expectedActive: boolean
  ) {
    const response = await fetch(
      `/api/sync-client?client_id=${encodeURIComponent(
        client.id
      )}`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
        cache: "no-store",
        signal: AbortSignal.timeout(25000),
      }
    );

    const result = await response.json();

    if (
      !response.ok ||
      result.synchronized !== true ||
      typeof result.active !== "boolean" ||
      result.active !== expectedActive
    ) {
      throw new Error(
        result.error || "SYNC_FAILED"
      );
    }

    return result;
  }

  // Suspender ou liberar cliente

  async function action(client: Client) {
    if (operation.current) return;

    const status =
      client.status === "active"
        ? "suspended"
        : "active";

    const confirmed = window.confirm(
      `${
        status === "active"
          ? "Liberar"
          : "Suspender"
      } o sistema de ${client.name}?`
    );

    if (!confirmed) return;

    operation.current = true;
    setBusy(true);

    let centralUpdated = false;

    try {
      // Verificar sessão administrativa

      const { data, error: sessionError } =
        await db.auth.getSession();

      const accessToken =
        data.session?.access_token;

      if (sessionError || !accessToken) {
        notify(
          "Sessão expirada. Faça login novamente."
        );
        return;
      }

      // Atualizar licença central

      const result = await db.rpc(
        "set_license_status",
        {
          p_client: client.id,
          p_status: status,
        }
      );

      if (result.error) {
        notify(result.error.message);
        return;
      }

      centralUpdated = true;

      // Clientes sem integração do banco

      if (!hasBankIntegration(client)) {
        await reload();

        notify(
          status === "active"
            ? "Licença central liberada."
            : "Licença central suspensa."
        );

        return;
      }

      // Sincronizar banco do cliente

      setSyncingId(client.id);

      try {
        await requestSync(
          client,
          accessToken,
          status === "active"
        );

        setSyncStatus((previous) => ({
          ...previous,
          [client.id]: "success",
        }));

        notify(
          status === "active"
            ? "Licença liberada e banco sincronizado."
            : "Licença suspensa e banco sincronizado."
        );

      } catch {
        setSyncStatus((previous) => ({
          ...previous,
          [client.id]: "error",
        }));

        notify(
          "A licença central foi alterada, mas a sincronização do banco falhou. Utilize o botão Sincronizar banco."
        );
      }

      await reload();

    } catch {
      notify(
        centralUpdated
          ? "A licença central foi alterada. Atualize o painel e confira a sincronização."
          : "Não foi possível concluir a operação."
      );
    } finally {
      operation.current = false;
      setBusy(false);
      setSyncingId(null);
    }
  }

  // Sincronização manual do banco

  async function syncClient(client: Client) {
    if (
      operation.current ||
      !hasBankIntegration(client)
    ) {
      return;
    }

    operation.current = true;
    setBusy(true);
    setSyncingId(client.id);

    try {
      const { data, error } =
        await db.auth.getSession();

      const accessToken =
        data.session?.access_token;

      if (error || !accessToken) {
        notify(
          "Sessão expirada. Faça login novamente."
        );
        return;
      }

      const result = await requestSync(
        client,
        accessToken,
        client.status === "active"
      );

      setSyncStatus((previous) => ({
        ...previous,
        [client.id]: "success",
      }));

      await reload();

      notify(
        result.active
          ? "Banco sincronizado. Licença ativa."
          : "Banco sincronizado. Licença suspensa."
      );

    } catch (error) {
      setSyncStatus((previous) => ({
        ...previous,
        [client.id]: "error",
      }));

      notify(
        "Falha na sincronização: " +
        (
          error instanceof Error
            ? error.message
            : "Erro desconhecido"
        )
      );

    } finally {
      operation.current = false;
      setBusy(false);
      setSyncingId(null);
    }
  }

  // Abrir confirmação

  function openConfirmation(client: Client) {
    if (
      operation.current ||
      licenses[client.id] === undefined
    ) {
      return;
    }

    setSelected(client);
    setConfirmation("");
    setAccepted(false);
    setNewKey("");
  }

  // Fechar confirmação

  function closeConfirmation() {
    if (operation.current) return;

    setSelected(null);
    setConfirmation("");
    setAccepted(false);
    setNewKey("");
  }

  const isRenewal = selected
    ? licenses[selected.id] === true
    : false;

  const requiredWord = isRenewal
    ? "RENOVAR"
    : "GERAR";

  const canGenerate =
    selected !== null &&
    licenses[selected.id] !== undefined &&
    confirmation.trim() === requiredWord &&
    accepted &&
    !busy &&
    !newKey;

  // Gerar ou renovar chave

  async function generateKey() {
    if (
      !selected ||
      !canGenerate ||
      operation.current
    ) {
      return;
    }

    operation.current = true;
    setBusy(true);

    try {
      const result = await db.rpc(
        "rotate_license",
        {
          p_client: selected.id,
          p_confirmation: confirmation.trim(),
          p_accepted: accepted,
        }
      );

      if (result.error) {
        notify(result.error.message);
        return;
      }

      if (
        typeof result.data !== "string" ||
        !result.data
      ) {
        notify(
          "Resposta inválida ao gerar chave."
        );
        return;
      }

      setNewKey(result.data);

      setConfirmation("");
      setAccepted(false);

      setLicenses((previous) => ({
        ...previous,
        [selected.id]: true,
      }));

      notify(
        "Nova chave gerada com sucesso."
      );

    } catch {
      notify(
        "Não foi possível gerar a chave."
      );
    } finally {
      operation.current = false;
      setBusy(false);
    }
  }

  // Copiar chave

  async function copyKey() {
    try {
      await navigator.clipboard.writeText(
        newKey
      );

      notify(
        "Chave copiada com sucesso."
      );
    } catch {
      notify(
        "Selecione e copie a chave manualmente."
      );
    }
  }

  return (
    <div className="grid gap-4">

      {/* Lista de clientes */}

      {clients.map((client) => (

        <div
          key={client.id}
          className="panel flex flex-wrap items-center gap-4"
        >

          {/* Informações do cliente */}

          <div className="flex-1">

            <h2>{client.name}</h2>

            <p className="muted">
              {client.id}
            </p>

            <div className="mt-2 text-xs">

              {licenses[client.id] === undefined ? (

                <span className="text-slate-500">
                  Licença não verificada
                </span>

              ) : licenses[client.id] ? (

                <span className="font-semibold text-emerald-700">
                  ● Chave configurada
                </span>

              ) : (

                <span className="font-semibold text-amber-600">
                  ● Chave não configurada
                </span>

              )}

            </div>

            {/* Status da sincronização */}

            {hasBankIntegration(client) && (

              <div className="mt-2 text-xs">

                {syncingId === client.id ? (

                  <span className="font-medium text-blue-600">
                    ● Sincronizando banco...
                  </span>

                ) : syncStatus[client.id] === "success" ? (

                  <span className="font-medium text-emerald-700">
                    ● Última sincronização concluída
                  </span>

                ) : syncStatus[client.id] === "error" ? (

                  <span className="font-medium text-red-600">
                    ● Falha na sincronização
                  </span>

                ) : (

                  <span className="font-medium text-slate-500">
                    ● Integração de banco configurada
                  </span>

                )}

              </div>

            )}

          </div>

          {/* Status da licença */}

          <span
            className={"pill " + client.status}
          >
            {client.status === "active"
              ? "Ativa"
              : "Suspensa"}
          </span>

          {/* Gerar ou renovar chave */}

          <button
            type="button"
            className="secondary"
            disabled={
              busy ||
              selected !== null ||
              licenses[client.id] === undefined
            }
            onClick={() =>
              openConfirmation(client)
            }
          >
            {licenses[client.id]
              ? "Renovar chave"
              : "Gerar chave"}
          </button>

          {/* Sincronizar banco */}

          {hasBankIntegration(client) && (

            <button
              type="button"
              className="secondary"
              disabled={
                busy || selected !== null
              }
              onClick={() => syncClient(client)}
            >

              <span className="inline-flex items-center justify-center gap-2">

                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className={
                    syncingId === client.id
                      ? "animate-spin"
                      : ""
                  }
                >
                  <path d="M20 11a8 8 0 1 0-2.34 5.66L21 13" />
                  <path d="M21 20v-7h-7" />
                </svg>

                {syncingId === client.id
                  ? "Sincronizando..."
                  : "Sincronizar banco"}

              </span>

            </button>

          )}

          {/* Suspender ou liberar */}

          <button
            type="button"
            disabled={
              busy || selected !== null
            }
            className={
              client.status === "active"
                ? "danger"
                : "primary"
            }
            onClick={() => action(client)}
          >
            {client.status === "active"
              ? "Suspender"
              : "Liberar"}
          </button>

        </div>

      ))}

      {/* Nenhum cliente */}

      {!clients.length && (

        <p className="muted">
          Nenhuma licença cadastrada.
        </p>

      )}

      {/* Modal de segurança */}

      {selected && (

        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/60 p-4 backdrop-blur-sm">

          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="license-title"
            className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl bg-white p-7 shadow-2xl"
          >

            {!newKey ? (

              <>

                {/* Ícone de segurança */}

                <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50 text-amber-600">

                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    width="28"
                    height="28"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11z" />
                    <path d="M12 8v4" />
                    <path d="M12 16h.01" />
                  </svg>

                </div>

                {/* Título */}

                <h2
                  id="license-title"
                  className="text-xl font-bold text-slate-800"
                >
                  {isRenewal
                    ? "Renovar chave de licenciamento"
                    : "Gerar chave de licenciamento"}
                </h2>

                <p className="mt-2 text-sm text-slate-500">
                  Confirme os dados antes de continuar.
                </p>

                {/* Cliente selecionado */}

                <div className="my-5 rounded-xl border border-slate-200 bg-slate-50 p-4">

                  <p className="text-xs uppercase tracking-wider text-slate-500">
                    Cliente selecionado
                  </p>

                  <p className="mt-1 text-lg font-bold text-slate-800">
                    {selected.name}
                  </p>

                  <p className="mt-1 text-xs text-slate-500">
                    {selected.product}
                  </p>

                </div>

                {/* Aviso de segurança */}

                <div className="mb-5 rounded-xl border border-red-200 bg-red-50 p-4">

                  <p className="mb-2 text-sm font-bold text-red-700">
                    Atenção: operação sensível
                  </p>

                  <p className="text-sm leading-relaxed text-red-700">

                    {isRenewal
                      ? "Esta operação invalidará imediatamente a chave anterior. O sistema do cliente poderá perder o acesso até que a nova chave seja configurada na hospedagem."
                      : "A chave será exibida uma única vez. Guarde-a em um local seguro e configure-a no ambiente do cliente."}

                  </p>

                </div>

                {/* Confirmação por texto */}

                <label className="text-sm font-semibold text-slate-700">

                  Digite {requiredWord} para confirmar

                  <input
                    type="text"
                    value={confirmation}
                    onChange={(event) =>
                      setConfirmation(
                        event.target.value
                      )
                    }
                    placeholder={requiredWord}
                    disabled={busy}
                    autoComplete="off"
                    spellCheck={false}
                    className="mt-2"
                  />

                </label>

                {/* Checkbox obrigatório */}

                <label className="my-5 flex cursor-pointer items-start gap-3">

                  <input
                    type="checkbox"
                    checked={accepted}
                    disabled={busy}
                    onChange={(event) =>
                      setAccepted(
                        event.target.checked
                      )
                    }
                    style={{
                      width: "18px",
                      height: "18px",
                      flexShrink: 0,
                    }}
                  />

                  <span className="text-sm font-normal leading-relaxed text-slate-600">

                    {isRenewal
                      ? "Estou ciente de que a chave anterior será invalidada e que o cliente poderá perder o acesso ao sistema."
                      : "Estou ciente de que preciso armazenar a chave em segurança."}

                  </span>

                </label>

                {/* Botões de confirmação */}

                <div className="flex gap-3">

                  <button
                    type="button"
                    className="secondary flex-1"
                    disabled={busy}
                    onClick={closeConfirmation}
                  >
                    Cancelar
                  </button>

                  <button
                    type="button"
                    disabled={!canGenerate}
                    onClick={generateKey}
                    className="flex-1 rounded-xl bg-red-700 px-4 py-3 text-sm font-semibold text-white transition hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-40"
                  >

                    {busy
                      ? "Processando..."
                      : isRenewal
                      ? "Confirmar renovação"
                      : "Gerar chave"}

                  </button>

                </div>

              </>

            ) : (

              <>

                {/* Chave gerada com sucesso */}

                <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-full bg-emerald-50 text-2xl text-emerald-600">
                  ✓
                </div>

                <h2
                  id="license-title"
                  className="text-xl font-bold text-slate-800"
                >
                  Chave gerada com sucesso
                </h2>

                <p className="mt-2 text-sm text-slate-500">
                  Cliente: {selected.name}
                </p>

                {/* Aviso de armazenamento */}

                <div className="my-5 rounded-xl border border-amber-200 bg-amber-50 p-4">

                  <p className="text-sm text-amber-800">
                    Copie e guarde esta chave agora.
                    Ela não será exibida novamente.
                    Não compartilhe a chave com
                    pessoas não autorizadas.
                  </p>

                </div>

                {/* ID do cliente */}

                <label>
                  ARGUS_CLIENT_ID
                </label>

                <div className="mb-5 mt-2 break-all rounded-xl border border-slate-200 bg-slate-50 p-4 font-mono text-sm text-slate-700">
                  {selected.id}
                </div>

                {/* Nova chave */}

                <label>
                  ARGUS_LICENSE_KEY
                </label>

                <div className="mt-2 select-all break-all rounded-xl border border-slate-200 bg-slate-50 p-4 font-mono text-sm text-slate-700">
                  {newKey}
                </div>

                {/* Copiar chave */}

                <button
                  type="button"
                  onClick={copyKey}
                  className="primary mt-4 w-full"
                >
                  Copiar chave
                </button>

                {/* Orientações */}

                <p className="my-5 text-xs leading-relaxed text-slate-500">

                  Atualize a variável ARGUS_LICENSE_KEY
                  na hospedagem do cliente e realize
                  um novo deploy para aplicar a
                  nova credencial.

                </p>

                {/* Concluir */}

                <button
                  type="button"
                  className="secondary w-full"
                  onClick={() => {
                    if (
                      window.confirm(
                        "Você já copiou e guardou a nova chave em segurança?"
                      )
                    ) {
                      closeConfirmation();
                    }
                  }}
                >
                  Concluir
                </button>

              </>

            )}

          </div>

        </div>

      )}

    </div>
  );
}
