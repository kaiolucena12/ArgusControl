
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

  // Aceitar somente requisições POST

  if (req.method !== "POST") {
    return send(405, {
      error: "METHOD_NOT_ALLOWED",
    });
  }

  // Variáveis de ambiente do Argus Control

  const supabaseUrl =
    process.env.SUPABASE_URL?.trim();

  const supabaseKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!supabaseUrl || !supabaseKey) {
    console.error("SERVER_NOT_CONFIGURED");

    return send(503, {
      error: "SERVER_NOT_CONFIGURED",
    });
  }

  // Verificar token de autenticação

  const accessToken = req.headers.authorization
    ?.replace(/^Bearer\s+/i, "")
    .trim();

  if (!accessToken) {
    return send(401, {
      error: "UNAUTHORIZED",
    });
  }

  try {

    // Conectar ao Supabase do Argus Control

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

    // Validar usuário autenticado

    const {
      data: authData,
      error: authError,
    } = await db.auth.getUser(accessToken);

    if (authError || !authData.user) {
      console.error("INVALID_SESSION");

      return send(401, {
        error: "INVALID_SESSION",
      });
    }

    // Verificar permissão administrativa

    const admin = await db
      .from("admins")
      .select("user_id")
      .eq("user_id", authData.user.id)
      .maybeSingle();

    if (admin.error) {
      console.error("ADMIN_LOOKUP_ERROR", {
        code: admin.error.code,
        message: admin.error.message,
      });

      return send(503, {
        error: "ADMIN_LOOKUP_ERROR",
      });
    }

    if (!admin.data) {
      console.error("ACCESS_DENIED");

      return send(403, {
        error: "ACCESS_DENIED",
      });
    }

    // Identificar cliente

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

    // Consultar cliente no banco central

    const client = await db
      .from("clients")
      .select("id,name,slug,status")
      .eq("id", clientId)
      .maybeSingle();

    if (client.error) {
      console.error("CLIENT_LOOKUP_ERROR", {
        code: client.error.code,
        message: client.error.message,
      });

      return send(503, {
        error: "CLIENT_LOOKUP_ERROR",
      });
    }

    if (!client.data) {
      return send(404, {
        error: "CLIENT_NOT_FOUND",
      });
    }

    // Configuração dos clientes integrados

    const integrations: Record<
      string,
      {
        url: string;
        secret: string;
      }
    > = {
      "alicias-makeup": {
        url: "https://alicias.vercel.app",

        secret:
          process.env.ALICIAS_SYNC_SECRET?.trim() ||
          "",
      },
    };

    const integration =
      integrations[client.data.slug];

    if (!integration || !integration.secret) {
      console.error(
        "CLIENT_SYNC_NOT_CONFIGURED",
        client.data.slug
      );

      return send(503, {
        error: "CLIENT_SYNC_NOT_CONFIGURED",
      });
    }

    // Validar formato da chave secreta

    if (
      !/^[a-f0-9]{64}$/i.test(
        integration.secret
      )
    ) {
      console.error("INVALID_SYNC_SECRET_FORMAT");

      return send(503, {
        error: "INVALID_SYNC_SECRET_FORMAT",
      });
    }

    // Montar endereço da API do cliente

    const syncUrl = new URL(
      "/api/sync-license",
      integration.url
    );

    console.log("CLIENT_SYNC_STARTED", {
      client: client.data.slug,
      expected_status: client.data.status,
      endpoint: syncUrl.toString(),
    });

    // Solicitar sincronização

    let response: Response;

    try {
      response = await fetch(
        syncUrl,
        {
          method: "POST",

          headers: {
            Authorization:
              `Bearer ${integration.secret}`,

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

      console.error(
        "CLIENT_CONNECTION_ERROR",
        reason
      );

      return send(502, {
        error: "CLIENT_CONNECTION_ERROR",
        reason,
      });
    }

    // Ler resposta da API do cliente

    const raw = await response.text();

    let result: any = null;

    try {
      result = JSON.parse(raw);
    } catch {
      result = null;
    }

    console.log("CLIENT_SYNC_HTTP_RESPONSE", {
      status: response.status,
      content_type:
        response.headers.get("content-type"),
      is_json: result !== null,
    });

    // Diagnóstico detalhado de falhas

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

      console.error("CLIENT_SYNC_FAILED", {
        client: client.data.slug,
        status: response.status,
        reason,
      });

      return send(502, {
        error:
          `CLIENT_SYNC_FAILED_${response.status}_${reason}`,

        http_status: response.status,

        reason,
      });
    }

    // Validar resposta recebida

    if (
      !result ||
      result.synchronized !== true ||
      typeof result.active !== "boolean"
    ) {
      console.error("INVALID_SYNC_RESPONSE", {
        client: client.data.slug,
        status: response.status,
      });

      return send(502, {
        error: "INVALID_SYNC_RESPONSE",
      });
    }

    // Confirmar status esperado

    const expectedActive =
      client.data.status === "active";

    if (result.active !== expectedActive) {

      console.error("LICENSE_STATUS_CHANGED", {
        expected: expectedActive,
        received: result.active,
      });

      return send(409, {
        error: "LICENSE_STATUS_CHANGED",
      });
    }

    // Sincronização concluída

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
