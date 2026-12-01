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

      // AUTH
      if (path === "/api/login") {
        if (request.method !== "POST") {
          return Response.json(
            {
              success: false,
              error: "Method Not Allowed"
            },
            {
              status: 405
            }
          );
        }

        return await login(request, env);
      }

      // WEATHER
      if (path.startsWith("/api/weather")) {
        return await Weather.handle(request, env);
      }

      // JOBS
      if (path.startsWith("/api/jobs")) {
        return await Jobs.handle(request, env);
      }

      // CUSTOMERS
      if (path.startsWith("/api/customers")) {
        return await Customers.handle(request, env);
      }

      // CONTRACTS
      if (path.startsWith("/api/contracts")) {
        return await Contracts.handle(request, env);
      }

      // CALENDAR
      if (path.startsWith("/api/calendar")) {
        return await Calendar.handle(request, env);
      }

      // MAP
      if (path.startsWith("/api/map")) {
        return await Map.handle(request, env);
      }

      // RADIO
      if (path.startsWith("/api/radio")) {
        return await Radio.handle(request, env);
      }

      // NOTIFICATIONS
      if (path.startsWith("/api/notify")) {
        return await Notify.handle(request, env);
      }

      return env.ASSETS.fetch(request);

    } catch (err) {

      console.error("Worker Error:", err);

      return Response.json(
        {
          success: false,
          error: err.message || "Server Error"
        },
        {
          status: 500
        }
      );
    }
  }
};

async function login(request, env) {

  let body;

  try {
    body = await request.json();
  } catch {
    return Response.json(
      {
        success: false,
        error: "Invalid request body"
      },
      {
        status: 400
      }
    );
  }

  const email = String(body.email || "").trim().toLowerCase();
  const password = String(body.password || "").trim();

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
    .prepare(
      "SELECT * FROM users WHERE lower(email) = ?"
    )
    .bind(email)
    .first();

  let type = "tree";

  if (!user) {

    user = await env.DB
      .prepare(
        "SELECT * FROM clients WHERE lower(email) = ?"
      )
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

  if ((user.password_hash || "") !== password) {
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
    try {
      await env.DB
        .prepare(
          "UPDATE users SET last_login_at = datetime('now') WHERE id = ?"
        )
        .bind(user.id)
        .run();
    } catch (e) {
      console.error("Login update failed:", e);
    }
  }

  return Response.json({
    success: true,
    user: {
      id: user.id ?? "",
      email: user.email ?? "",
      name: user.name ?? "",
      phone: user.phone ?? "",
      avatar_url: user.avatar_url ?? "",
      address: user.address ?? "",
      city: user.city ?? "",
      state: user.state ?? "",
      zip: user.zip ?? "",
      type
    }
  });
}
