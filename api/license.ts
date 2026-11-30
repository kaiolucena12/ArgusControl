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

  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !supabaseKey) {
    console.error("SUPABASE_ENV_MISSING", {
      SUPABASE_URL: Boolean(supabaseUrl),
      SUPABASE_SERVICE_ROLE_KEY: Boolean(supabaseKey),
    });

    return send(503, {
      error: "SUPABASE_NOT_CONFIGURED",
    });
  }

  const id = new URL(
    req.url ?? "/",
    "http://localhost"
  ).searchParams.get("client_id");

  const token = req.headers.authorization?.replace(
    /^Bearer /,
    ""
  );

  if (
    !id ||
    !/^[0-9a-f-]{36}$/i.test(id) ||
    !token ||
    !/^[0-9a-f]{64}$/.test(token)
  ) {
    return send(401, {
      error: "unauthorized",
    });
  }

  try {
    const db = createClient(
      supabaseUrl,
      supabaseKey,
      {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
      }
    );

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
      return send(401, {
        error: "unauthorized",
      });
    }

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
      return send(401, {
        error: "unauthorized",
      });
    }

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

    return send(200, {
      active: client.data.status === "active",
      version: client.data.version,
    });

  } catch (error) {
    console.error(
      "LICENSE_API_ERROR",
      error instanceof Error
        ? error.message
        : "Unknown error"
    );

    return send(503, {
      error: "LICENSE_API_ERROR",
    });
  }
}