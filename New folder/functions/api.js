import admin from "firebase-admin";

let app;

function init(env) {
  if (!app) {
    app = admin.initializeApp({
      credential: admin.credential.cert({
        projectId: env.FB_PROJECT_ID,
        clientEmail: env.FB_CLIENT_EMAIL,
        privateKey: env.FB_PRIVATE_KEY.replace(/\\n/g, "\n"),
      }),
    });
  }
}

async function getUser(req) {
  const cookie = req.headers.get("Cookie") || "";
  const match = cookie.match(/session=([^;]+)/);
  if (!match) return null;
  try {
    return await admin.auth().verifySessionCookie(match[1], true);
  } catch {
    return null;
  }
}

export async function onRequest(context) {
  const { request, env } = context;
  init(env);

  const url = new URL(request.url);

  /* ===== REGISTER ===== */
  if (url.pathname === "/api/register" && request.method === "POST") {
    const { email, password } = await request.json();
    await admin.auth().createUser({ email, password });
    return Response.json({ ok: true });
  }

  /* ===== LOGIN ===== */
  if (url.pathname === "/api/login" && request.method === "POST") {
    const { email, password } = await request.json();

    const r = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${env.FB_API_KEY}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          password,
          returnSecureToken: true,
        }),
      }
    );

    const d = await r.json();
    if (!d.idToken) {
      return new Response("Login gagal", { status: 401 });
    }

    const session = await admin.auth().createSessionCookie(d.idToken, {
      expiresIn: 7 * 24 * 60 * 60 * 1000, // 7 hari
    });

    return new Response(JSON.stringify({ ok: true }), {
      headers: {
        "Set-Cookie": `session=${session}; HttpOnly; Secure; Path=/; Max-Age=604800`,
        "Content-Type": "application/json",
      },
    });
  }

  /* ===== LOGOUT ===== */
  if (url.pathname === "/api/logout") {
    return new Response("ok", {
      headers: {
        "Set-Cookie": "session=; Path=/; Max-Age=0",
      },
    });
  }

  /* ===== ADD FINANCE ===== */
  if (url.pathname === "/api/add" && request.method === "POST") {
    const user = await getUser(request);
    if (!user) return new Response("Unauthorized", { status: 401 });

    const { amount, type } = await request.json();

    await admin
      .firestore()
      .collection("users")
      .doc(user.uid)
      .collection("finance")
      .add({
        amount: parseFloat(amount),
        type,
        created: Date.now(),
      });

    return Response.json({ ok: true });
  }

  /* ===== LIST FINANCE ===== */
  if (url.pathname === "/api/list") {
    const user = await getUser(request);
    if (!user) return new Response("Unauthorized", { status: 401 });

    const snap = await admin
      .firestore()
      .collection("users")
      .doc(user.uid)
      .collection("finance")
      .get();

    return Response.json(snap.docs.map((d) => d.data()));
  }

  return new Response("Not Found", { status: 404 });
}
