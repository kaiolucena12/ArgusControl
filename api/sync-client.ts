import process from "node:process";
import { createClient } from "@supabase/supabase-js";

import type {
  IncomingMessage,
  ServerResponse,
} from "node:http";

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse
) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json");

  const send = (status: number, body: object) => {
    res.statusCode = status;
    return res.end(JSON.stringify(body));
  };

  // 01. VALIDAR METODO

  if (req.method !== "POST") {
    return send(405, {
      error: "METHOD_NOT_ALLOWED",
    });
  }

  // 02. VARIAVEIS DE AMBIENTE

  const supabaseUrl =
    process.env.SUPABASE_URL?.trim();

  const supabaseKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!supabaseUrl || !supabaseKey) {
    return send(503, {
      error: "SERVER_NOT_CONFIGURED",
    });
  }

  // 03. VALIDAR TOKEN

  const accessToken = req.headers.authorization
    ?.replace(/^Bearer\s+/i, "")
    .trim();

  if (!accessToken) {
    return send(401, {
      error: "UNAUTHORIZED",
    });
  }

  try {

    // 04. CONECTAR AO ARGUS CONTROL

    const db = createClient(
      supabaseUrl,
      supabaseKey,
      {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
        },
      }
    );

    // 05. VALIDAR USUARIO

    const {
      data: authData,
      error: authError,
    } = await db.auth.getUser(accessToken);

    if (authError || !authData.user) {
      return send(401, {
        error: "INVALID_SESSION",
      });
    }

    // 06. VALIDAR ADMINISTRADOR

    const admin = await db
      .from("admins")
      .select("user_id")
      .eq("user_id", authData.user.id)
      .maybeSingle();

    if (admin.error) {
      return send(503, {
        error: "ADMIN_LOOKUP_ERROR",
      });
    }

    if (!admin.data) {
      return send(403, {
        error: "ACCESS_DENIED",
      });
    }

    // 07. IDENTIFICAR CLIENTE

    const url = new URL(
      req.url ?? "/",
      "http://localhost"
    );

    const clientId =
      url.searchParams.get("client_id");

    if (
      !clientId ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        clientId
      )
    ) {
      return send(400, {
        error: "INVALID_CLIENT",
      });
    }

    // 08. CONSULTAR CLIENTE

    const client = await db
      .from("clients")
      .select("id,name,slug,status")
      .eq("id", clientId)
      .maybeSingle();

    if (client.error) {
      return send(503, {
        error: "CLIENT_LOOKUP_ERROR",
      });
    }

    if (!client.data) {
      return send(404, {
        error: "CLIENT_NOT_FOUND",
      });
    }

    // 09. BUSCAR INTEGRACAO UNIVERSAL

    const integration = await db
      .from("client_integrations")
      .select("id,sync_url,sync_secret,enabled")
      .eq("client_id", clientId)
      .maybeSingle();

    if (integration.error) {
      console.error(
        "INTEGRATION_LOOKUP_ERROR",
        integration.error.code
      );

      return send(503, {
        error: "INTEGRATION_LOOKUP_ERROR",
      });
    }

    let integrationUrl = "";
    let integrationSecret = "";
    let integrationId: string | null = null;

    // CONFIGURACAO DINAMICA

    if (integration.data) {

      if (!integration.data.enabled) {
        return send(403, {
          error: "INTEGRATION_DISABLED",
        });
      }

      integrationUrl =
        integration.data.sync_url.trim();

      integrationSecret =
        integration.data.sync_secret.trim();

      integrationId = integration.data.id;

    } else if (
      client.data.slug === "alicias-makeup"
    ) {

      // COMPATIBILIDADE TEMPORARIA
      // Preserva a integracao existente.

      integrationUrl =
        "https://alicias.vercel.app";

      integrationSecret =
        process.env.ALICIAS_SYNC_SECRET?.trim() ||
        "";

    }

    if (!integrationUrl || !integrationSecret) {
      return send(503, {
        error: "CLIENT_SYNC_NOT_CONFIGURED",
      });
    }

    // 10. VALIDAR CHAVE SECRETA

    if (
      !/^[a-f0-9]{64}$/i.test(
        integrationSecret
      )
    ) {
      return send(503, {
        error: "INVALID_SYNC_SECRET_FORMAT",
      });
    }

    // 11. VALIDAR ENDERECO REMOTO

    let syncUrl: URL;

    try {

      const target = new URL(integrationUrl);

      const hostname =
        target.hostname.toLowerCase();

      const validHostname =
        /^[a-z0-9][a-z0-9-]*\.vercel\.app$/.test(
          hostname
        );

      if (
        target.protocol !== "https:" ||
        !validHostname ||
        target.username ||
        target.password ||
        target.port ||
        target.search ||
        target.hash
      ) {
        return send(400, {
          error: "INVALID_INTEGRATION_URL",
        });
      }

      syncUrl = new URL(
        "/api/sync-license",
        target.origin
      );

    } catch {
      return send(400, {
        error: "INVALID_INTEGRATION_URL",
      });
    }

    // 12. REGISTRAR STATUS DA SINCRONIZACAO

    async function updateSyncStatus(
      status: "success" | "error",
      error: string | null = null
    ) {
      if (!integrationId) return;

      const result = await db
        .from("client_integrations")
        .update({
          last_sync_at: new Date().toISOString(),
          last_sync_status: status,
          last_sync_error: error,
          updated_at: new Date().toISOString(),
        })
        .eq("id", integrationId);

      if (result.error) {
        console.error(
          "SYNC_LOG_UPDATE_ERROR",
          result.error.code
        );
      }
    }

    // 13. INICIAR SINCRONIZACAO

    console.log("CLIENT_SYNC_STARTED", {
      client: client.data.slug,
      expected_status: client.data.status,
    });

    let response: Response;

    try {

      response = await fetch(
        syncUrl,
        {
          method: "POST",

          headers: {
            Authorization:
              `Bearer ${integrationSecret}`,

            "Content-Type":
              "application/json",

            Accept:
              "application/json",
          },

          body: JSON.stringify({}),

          cache: "no-store",

          redirect: "error",

          signal: AbortSignal.timeout(15000),
        }
      );

    } catch (error) {

      const reason =
        error instanceof Error
          ? error.name
          : "UNKNOWN_ERROR";

      await updateSyncStatus(
        "error",
        "CLIENT_CONNECTION_ERROR"
      );

      return send(502, {
        error: "CLIENT_CONNECTION_ERROR",
        reason,
      });

    }

    // 14. INTERPRETAR RESPOSTA

    const raw = await response.text();

    let result: any = null;

    try {
      result = JSON.parse(raw);
    } catch {
      result = null;
    }

    // 15. VALIDAR RESPOSTA HTTP

    if (!response.ok) {

      let reason = "UNKNOWN_ERROR";

      if (result === null) {

        reason = "NON_JSON_RESPONSE";

      } else if (
        typeof result.error === "string" &&
        /^[A-Z0-9_]{1,80}$/.test(result.error)
      ) {

        reason = result.error;

      }

      const message =
        `CLIENT_SYNC_FAILED_${response.status}_${reason}`;

      await updateSyncStatus(
        "error",
        message
      );

      return send(502, {
        error: message,
        http_status: response.status,
        reason,
      });

    }

    // 16. VALIDAR RESULTADO DA SINCRONIZACAO

    if (
      !result ||
      result.synchronized !== true ||
      typeof result.active !== "boolean"
    ) {

      await updateSyncStatus(
        "error",
        "INVALID_SYNC_RESPONSE"
      );

      return send(502, {
        error: "INVALID_SYNC_RESPONSE",
      });

    }

    // 17. VERIFICAR STATUS ESPERADO

    const expectedActive =
      client.data.status === "active";

    if (result.active !== expectedActive) {

      await updateSyncStatus(
        "error",
        "LICENSE_STATUS_CHANGED"
      );

      return send(409, {
        error: "LICENSE_STATUS_CHANGED",
      });

    }

    // 18. REGISTRAR SUCESSO

    await updateSyncStatus("success");

    console.log("CLIENT_SYNC_SUCCESS", {
      client: client.data.slug,
      active: result.active,
    });

    return send(200, {
      synchronized: true,
      client: client.data.name,
      active: result.active,
      status: result.active
        ? "active"
        : "suspended",
    });

  } catch (error) {

    console.error(
      "SYNC_CLIENT_INTERNAL_ERROR",
      error instanceof Error
        ? error.name
        : "UNKNOWN_ERROR"
    );

    return send(503, {
      error: "SYNC_CLIENT_INTERNAL_ERROR",
    });

  }
}