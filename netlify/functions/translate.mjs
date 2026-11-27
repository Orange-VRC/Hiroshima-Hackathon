export const handler = async (event) => {
  const headers = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  };

  if (event.httpMethod === "OPTIONS") {
    return { statusCode: 204, headers, body: "" };
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return { statusCode: 500, headers, body: JSON.stringify({ error: "GEMINI_API_KEY is not set" }) };
  }

  // GETで直接アクセスしたときに、このAPIキーで使えるモデル一覧を表示する診断機能
  if (event.httpMethod === "GET") {
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`);
      const d = await r.json();
      const models = (d.models || [])
        .filter((m) => m.supportedGenerationMethods?.includes("generateContent"))
        .map((m) => m.name);
      return { statusCode: 200, headers, body: JSON.stringify({ availableModels: models }, null, 2) };
    } catch (e) {
      return { statusCode: 500, headers, body: JSON.stringify({ error: e.message }) };
    }
  }

  try {
    const body = JSON.parse(event.body || "{}");
    const {
      category = "魚介類",
      name = "",
      origin = "広島市中央卸売市場",
      kg = 5,
      price = 1500,
      reason = "",
      safety = "cook",
      allergen = "",
    } = body;

    const isCookOnly = safety !== "raw";
    const safetyRule = isCookOnly
      ? "【厳守】要加熱（生食不可）。刺身・カルパッチョ・生サラダ等の生食・半生は絶対禁止。必ず加熱料理のみ提案。"
      : "生食可。生食・加熱どちらも提案可能。";

    const prompt = `広島市中央卸売市場の食材を飲食店向けに翻訳し、JSONのみで出力。
カテゴリ:${category} / 品名:${name} / 産地:${origin} / ${kg}kg ${price}円 / 理由:${reason || "規格外"} / 安全:${isCookOnly ? "要加熱" : "生食可"} / アレルギー:${allergen || "なし"}
${safetyRule}
※食材特性に合った本格料理名にし、「傷ついた」「折れた」等のネガティブ語は料理名に含めないこと。
JSONスキーマ:
{"risk":"調理リスク1文","avoid":"回避法1文","menus":{"イタリアン":["料理1","料理2"],"和食":["料理1","料理2"],"居酒屋":["料理1","料理2"]},"steps":{"イタリアン":["手順1","手順2","手順3"],"和食":["手順1","手順2","手順3"],"居酒屋":["手順1","手順2","手順3"]}}`;

    // 8秒でタイムアウトさせて空レスポンスを防ぐ
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);

    const model = "gemini-3.8-flash";
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            responseMimeType: "application/json",
            temperature: 0.4,
            maxOutputTokens: 1024,
          },
        }),
      }
    );
    clearTimeout(timer);

    if (!res.ok) {
      const errText = await res.text();
      return { statusCode: 500, headers, body: JSON.stringify({ model, status: res.status, error: errText }) };
    }

    const data = await res.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) {
      return { statusCode: 500, headers, body: JSON.stringify({ model, error: "Empty response", data }) };
    }

    const cleaned = rawText.replace(/^```json\s*/i, "").replace(/```\s*$/, "").trim();
    const parsed = JSON.parse(cleaned);

    return {
      statusCode: 200,
      headers,
      body: JSON.stringify({ ...parsed, aiPowered: true }),
    };
  } catch (err) {
    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({ error: err.name === "AbortError" ? "Timeout (8s exceeded)" : err.message }),
    };
  }
};
