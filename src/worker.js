import * as Weather from "./work-weather.js";
import * as Jobs from "./work-jobs.js";
import * as Customers from "./work-customers.js";
import * as Contracts from "./work-contracts.js";
import * as Calendar from "./work-calendar.js";
import * as Map from "./work-map.js";
import * as Radio from "./work-radio.js";
import * as Notify from "./notify-work.js";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    try {

      if (path === "/api/login" && request.method === "POST") {
        return await login(request, env);
      }

      if (path.startsWith("/api/weather")) {
        return await Weather.handle(request, env);
      }

      if (path.startsWith("/api/jobs")) {
        return await Jobs.handle(request, env);
      }

      if (path.startsWith("/api/customers")) {
        return await Customers.handle(request, env);
      }

      if (path.startsWith("/api/contracts")) {
        return await Contracts.handle(request, env);
      }

      if (path.startsWith("/api/calendar")) {
        return await Calendar.handle(request, env);
      }

      if (path.startsWith("/api/map")) {
        return await Map.handle(request, env);
      }

      if (path.startsWith("/api/radio")) {
        return await Radio.handle(request, env);
      }

      if (path.startsWith("/api/notify")) {
        return await Notify.handle(request, env);
      }

      return await env.ASSETS.fetch(request);

    } catch (error) {
      console.error(error);

      return Response.json(
        {
          success: false,
          error: error.message || "Server Error"
        },
        {
          status: 500
        }
      );
    }
  }
};

async function login(request, env) {
  const { email, password } = await request.json();

  if (!email || !password) {
    return Response.json(
      {
        success: false,
        error: "Email and password are required"
      },
      {
        status: 400
      }
    );
  }

  let user = await env.DB
    .prepare(`
      SELECT *
      FROM users
      WHERE email = ?
    `)
    .bind(email)
    .first();

  let type = "tree";

  if (!user) {
    user = await env.DB
      .prepare(`
        SELECT *
        FROM clients
        WHERE email = ?
      `)
      .bind(email)
      .first();

    type = "client";
  }

  if (!user) {
    return Response.json(
      {
        success: false,
        error: "Invalid email or password"
      },
      {
        status: 401
      }
    );
  }

  if (user.password_hash !== password) {
    return Response.json(
      {
        success: false,
        error: "Invalid email or password"
      },
      {
        status: 401
      }
    );
  }

  if (type === "tree") {
    await env.DB
      .prepare(`
        UPDATE users
        SET last_login_at = datetime('now')
        WHERE id = ?
      `)
      .bind(user.id)
      .run();
  }

  return Response.json({
    success: true,
    user: {
      id: user.id,
      email: user.email || "",
      name: user.name || "",
      phone: user.phone || "",
      avatar_url: user.avatar_url || "",
      address: user.address || "",
      city: user.city || "",
      state: user.state || "",
      zip: user.zip || "",
      type
    }
  });
}
