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

  if (event.httpMethod === "GET") {
    return { statusCode: 200, headers, body: JSON.stringify({ status: "ok" }) };
  }

  const startTime = Date.now();

  try {
    const body = JSON.parse(event.body || "{}");

    if (body.mode === "image") {
      const { dishName = "", genre = "", ingredient = "" } = body;
      const imgPrompt = `プロのフードカメラマンが撮影した、飲食店で提供される「${dishName}」（業態:${genre}、主食材:${ingredient}）の美味しそうな完成料理写真。自然光、上品な盛り付け、文字やロゴなし、4:3構図。`;
      const imageModels = ["gemini-2.5-flash-image", "gemini-3.1-flash-image"];
      const errors = [];

      for (const model of imageModels) {
        const remaining = 8500 - (Date.now() - startTime);
        if (remaining < 2000) break;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), Math.min(remaining, 6500));
        try {
          const res = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              signal: controller.signal,
              body: JSON.stringify({
                contents: [{ parts: [{ text: imgPrompt }] }],
                generationConfig: {
                  responseModalities: ["IMAGE", "TEXT"],
                },
              }),
            }
          );
          clearTimeout(timer);

          if (!res.ok) {
            errors.push({ model, status: res.status });
            continue;
          }

          const data = await res.json();
          const parts = data?.candidates?.[0]?.content?.parts || [];
          const imgPart = parts.find((p) => p.inlineData?.data);
          if (imgPart) {
            const mime = imgPart.inlineData.mimeType || "image/png";
            return {
              statusCode: 200,
              headers,
              body: JSON.stringify({
                imageUrl: `data:${mime};base64,${imgPart.inlineData.data}`,
                usedModel: model,
              }),
            };
          }
          errors.push({ model, error: "No image data returned" });
        } catch (e) {
          clearTimeout(timer);
          errors.push({ model, error: e.name === "AbortError" ? "Timeout" : e.message });
        }
      }

      return {
        statusCode: 503,
        headers,
        body: JSON.stringify({ error: "Image generation unavailable", details: errors }),
      };
    }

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
      ? "【厳守】要加熱（生食不可）。刺身・カルパッチョ・生サラダ等の生食・半生は絶対禁止。必ず十分に加熱する料理のみ提案。"
      : "生食可。生食・加熱どちらも提案可能。";

    const prompt = `広島市中央卸売市場の食材を飲食店向けに翻訳し、JSONのみで簡潔に出力。
カテゴリ:${category} / 品名:${name} / 産地:${origin} / ${kg}kg ${price}円 / 理由:${reason || "規格外"} / 安全:${isCookOnly ? "要加熱" : "生食可"} / アレルギー:${allergen || "なし"}
${safetyRule}
※食材特性に合った本格料理名にし、「傷ついた」「折れた」「虫食い」等のネガティブ語は料理名に含めないこと。
※styleは次から1つ選択: "saute" | "simmer" | "steam" | "pasta" | "salad" | "fried" | "dessert"
※各レシピのstepsは実際の調理手順を簡潔に3ステップで記載すること。
JSONスキーマ:
{"risk":"調理リスク1文","avoid":"回避法1文","menus":{"イタリアン":[{"title":"料理1","time":"約15分","style":"saute","steps":["調理1","調理2","調理3"],"tip":"仕上げのコツ1文"},{"title":"料理2","time":"約20分","style":"simmer","steps":["調理1","調理2","調理3"],"tip":"仕上げのコツ1文"}],"和食":[{"title":"料理1","time":"約15分","style":"simmer","steps":["調理1","調理2","調理3"],"tip":"コツ"},{"title":"料理2","time":"約15分","style":"saute","steps":["調理1","調理2","調理3"],"tip":"コツ"}],"居酒屋":[{"title":"料理1","time":"約10分","style":"fried","steps":["調理1","調理2","調理3"],"tip":"コツ"},{"title":"料理2","time":"約15分","style":"saute","steps":["調理1","調理2","調理3"],"tip":"コツ"}]},"steps":{"イタリアン":["下処理1","下処理2","下処理3"],"和食":["下処理1","下処理2","下処理3"],"居酒屋":["下処理1","下処理2","下処理3"]}}`;

    const models = [
      { name: "gemini-3.7-flash", timeout: 5500 },
      { name: "gemini-3.5-flash-lite", timeout: 3200 },
      { name: "gemini-3.8-flash", timeout: 2500 },
    ];
    const errors = [];

    for (const m of models) {
      const remaining = 9000 - (Date.now() - startTime);
      if (remaining < 1800) break;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), Math.min(m.timeout, remaining));
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${m.name}:generateContent?key=${apiKey}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: controller.signal,
            body: JSON.stringify({
              contents: [{ parts: [{ text: prompt }] }],
              generationConfig: {
                responseMimeType: "application/json",
                temperature: 0.4,
                maxOutputTokens: 2048,
              },
            }),
          }
        );
        clearTimeout(timer);

        if (!res.ok) {
          errors.push({ model: m.name, status: res.status });
          continue;
        }

        const data = await res.json();
        const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (!rawText) {
          errors.push({ model: m.name, error: "Empty response" });
          continue;
        }

        const cleaned = rawText.replace(/^```json\s*/i, "").replace(/```\s*$/, "").trim();
        const parsed = JSON.parse(cleaned);

        return {
          statusCode: 200,
          headers,
          body: JSON.stringify({ ...parsed, aiPowered: true, usedModel: m.name }),
        };
      } catch (e) {
        clearTimeout(timer);
        errors.push({ model: m.name, error: e.name === "AbortError" ? "Timeout" : e.message });
      }
    }

    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({ error: "All models failed", details: errors }),
    };
  } catch (err) {
    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({ error: err.message }),
    };
  }
};
