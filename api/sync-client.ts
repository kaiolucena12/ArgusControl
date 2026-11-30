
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

  if (req.method !== "POST") {
    return send(405, {
      error: "METHOD_NOT_ALLOWED",
    });
  }

  const supabaseUrl =
    process.env.SUPABASE_URL?.trim();

  const supabaseKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!supabaseUrl || !supabaseKey) {
    return send(503, {
      error: "SERVER_NOT_CONFIGURED",
    });
  }

  const accessToken = req.headers.authorization
    ?.replace(/^Bearer\s+/i, "")
    .trim();

  if (!accessToken) {
    return send(401, {
      error: "UNAUTHORIZED",
    });
  }

  try {

    // Conexão administrativa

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

    // Validar o usuário autenticado

    const { data: authData, error: authError } =
      await db.auth.getUser(accessToken);

    if (authError || !authData.user) {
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
      console.error(
        "ADMIN_LOOKUP_ERROR",
        admin.error.code
      );

      return send(503, {
        error: "ADMIN_LOOKUP_ERROR",
      });
    }

    if (!admin.data) {
      return send(403, {
        error: "ACCESS_DENIED",
      });
    }

    // Identificar o cliente

    const url = new URL(
      req.url ?? "/",
      "http://localhost"
    );

    const clientId =
      url.searchParams.get("client_id");

    if (
      !clientId ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clientId)
    ) {
      return send(400, {
        error: "INVALID_CLIENT",
      });
    }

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

    // Configuração segura dos clientes integrados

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
          process.env.ALICIAS_SYNC_SECRET?.trim() || "",
      },
    };

    const integration =
      integrations[client.data.slug];

    if (!integration || !integration.secret) {
      return send(503, {
        error: "CLIENT_SYNC_NOT_CONFIGURED",
      });
    }

    // Solicitar sincronização ao sistema do cliente

    const response = await fetch(
      new URL(
        "/api/sync-license",
        integration.url
      ),
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${integration.secret}`,
          "Content-Type": "application/json",
        },
        cache: "no-store",
        signal: AbortSignal.timeout(15000),
      }
    );

    if (!response.ok) {
      console.error(
        "CLIENT_SYNC_FAILED",
        response.status
      );

      return send(502, {
        error: "CLIENT_SYNC_FAILED",
        http_status: response.status,
      });
    }

    const result = await response.json();

    if (
      result.synchronized !== true ||
      typeof result.active !== "boolean"
    ) {
      return send(502, {
        error: "INVALID_SYNC_RESPONSE",
      });
    }

    // Confirmar o resultado da sincronização

    const expectedActive =
      client.data.status === "active";

    if (result.active !== expectedActive) {
      return send(409, {
        error: "LICENSE_STATUS_CHANGED",
      });
    }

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

  } catch {
    console.error("SYNC_CLIENT_INTERNAL_ERROR");

    return send(503, {
      error: "SYNC_CLIENT_INTERNAL_ERROR",
    });
  }
}
