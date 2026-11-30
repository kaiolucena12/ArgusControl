import process from "node:process";
import { createClient } from "@supabase/supabase-js";
import { createHash, timingSafeEqual } from "node:crypto";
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

  if (req.method !== "GET") {
    return send(405, {
      error: "method_not_allowed",
    });
  }

  const supabaseUrl =
    process.env.SUPABASE_URL?.trim();

  const supabaseKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  // Verificação das variáveis de ambiente

  if (!supabaseUrl || !supabaseKey) {
    console.error("SUPABASE_ENV_MISSING", {
      SUPABASE_URL: Boolean(supabaseUrl),
      SUPABASE_SERVICE_ROLE_KEY: Boolean(supabaseKey),
    });

    return send(503, {
      error: "SUPABASE_NOT_CONFIGURED",
    });
  }

  // Diagnóstico seguro das credenciais

  try {
    const hostname = new URL(supabaseUrl).hostname;
    const projectRef = hostname.split(".")[0];

    console.log("SUPABASE_URL_HOST:", hostname);

    if (supabaseKey.startsWith("sb_secret_")) {

      console.log("SUPABASE_KEY_TYPE: SECRET_KEY");

    } else if (
      supabaseKey.startsWith("sb_publishable_")
    ) {

      console.error("SUPABASE_KEY_TYPE: PUBLISHABLE_KEY");

      return send(503, {
        error: "SUPABASE_WRONG_KEY_TYPE",
      });

    } else {

      const parts = supabaseKey.split(".");

      if (parts.length !== 3) {
        console.error("SUPABASE_INVALID_KEY_FORMAT");

        return send(503, {
          error: "SUPABASE_INVALID_KEY_FORMAT",
        });
      }

      const payload = JSON.parse(
        Buffer.from(
          parts[1],
          "base64url"
        ).toString("utf8")
      );

      console.log("SUPABASE_ROLE:", payload.role);
      console.log("SUPABASE_PROJECT:", payload.ref);

      if (payload.role !== "service_role") {

        console.error("SUPABASE_WRONG_ROLE");

        return send(503, {
          error: "SUPABASE_WRONG_ROLE",
        });

      }

      if (
        hostname.endsWith(".supabase.co") &&
        payload.ref &&
        payload.ref !== projectRef
      ) {

        console.error("SUPABASE_PROJECT_MISMATCH");

        return send(503, {
          error: "SUPABASE_PROJECT_MISMATCH",
        });

      }
    }

  } catch {

    console.error("SUPABASE_KEY_DIAGNOSTIC_ERROR");

    return send(503, {
      error: "SUPABASE_KEY_DIAGNOSTIC_ERROR",
    });

  }

  // Identificação do cliente

  const id = new URL(
    req.url ?? "/",
    "http://localhost"
  ).searchParams.get("client_id");

  const token = req.headers.authorization
    ?.replace(/^Bearer\s+/i, "")
    .trim();

  if (
    !id ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ||
    !token ||
    !/^[0-9a-f]{64}$/.test(token)
  ) {

    console.warn("LICENSE_INVALID_CREDENTIALS");

    return send(401, {
      error: "unauthorized",
    });

  }

  try {

    // Conexão administrativa com o Supabase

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

    // Consultar a licença

    const key = await db
      .from("license_keys")
      .select("token_hash")
      .eq("client_id", id)
      .maybeSingle();

    if (key.error) {

      console.error(
        "LICENSE_DATABASE_ERROR",
        key.error.code,
        key.error.message
      );

      return send(503, {
        error: "LICENSE_DATABASE_ERROR",
      });

    }

    if (!key.data) {

      console.warn("LICENSE_NOT_FOUND");

      return send(401, {
        error: "unauthorized",
      });

    }

    // Validar a chave de licenciamento

    const hash = createHash("sha256")
      .update(token)
      .digest();

    const storedHash = Buffer.from(
      key.data.token_hash,
      "hex"
    );

    if (
      hash.length !== storedHash.length ||
      !timingSafeEqual(hash, storedHash)
    ) {

      console.warn("LICENSE_HASH_MISMATCH");

      return send(401, {
        error: "unauthorized",
      });

    }

    // Consultar o status do cliente

    const client = await db
      .from("clients")
      .select("status,version")
      .eq("id", id)
      .single();

    if (client.error) {

      console.error(
        "CLIENT_DATABASE_ERROR",
        client.error.code,
        client.error.message
      );

      return send(503, {
        error: "CLIENT_DATABASE_ERROR",
      });

    }

    const active = client.data.status === "active";

    console.log("LICENSE_VALIDATION_SUCCESS", {
      active,
      status: client.data.status,
    });

    // Retornar autorização ao sistema do cliente

    return send(200, {
      active,
      status: active ? "active" : "suspended",
      version: client.data.version,
    });

  } catch (error) {

    console.error(
      "LICENSE_API_ERROR",
      error instanceof Error
        ? error.name
        : "Unknown error"
    );

    return send(503, {
      error: "LICENSE_API_ERROR",
    });

  }
}