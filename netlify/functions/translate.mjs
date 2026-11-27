export const handler = async (event) => {
  if (event.httpMethod === "OPTIONS") {
    return {
      statusCode: 204,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
      },
      body: "",
    };
  }

  if (event.httpMethod !== "POST") {
    return { statusCode: 405, body: JSON.stringify({ error: "Method Not Allowed" }) };
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return { statusCode: 500, body: JSON.stringify({ error: "GEMINI_API_KEY is not set" }) };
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
      ? "【絶対厳守】この食材は「要加熱（生食不可）」です。刺身・カルパッチョ・非加熱マリネ・生サラダ・たたき等の生食・半生メニューは絶対に提案しないでください。すべて中心部まで十分に加熱する料理のみを提案してください。"
      : "この食材は出品者により「生食可」と確認されています。生食・加熱のどちらの調理法も提案可能です。";

    const prompt = `あなたは広島市中央卸売市場と市内飲食店をつなぐ、プロの料理人兼食品衛生アドバイザーです。
以下の出品食材の特性を正確に踏まえ、飲食店の料理長が迷わず仕入れて調理できるよう翻訳し、指定のJSON形式のみで出力してください。

【出品情報】
- カテゴリ: ${category}
- 品名: ${name}
- 産地: ${origin}
- 重量: ${kg}kg / 卸値: ${price}円
- 市場に出せない理由（出品者記載）: ${reason || "規格外・未利用品"}
- 安全区分: ${isCookOnly ? "要加熱（生食不可）" : "生食可"}
- アレルギー等: ${allergen || "特記なし"}

${safetyRule}
※品名（${name}）の本来の食材特性に完全に合った、実際に飲食店で提供できる魅力的な料理名と下処理手順を提案してください。
※「傷ついた」「折れた」「未利用」などのネガティブな修飾語は料理名に含めず、美味しそうなメニュー名にしてください（例：「傷ついたマスカット」→「マスカットの白ワインコンポート」等）。
※食品表示法・薬機法に抵触する表現は禁止です。

【出力JSONスキーマ】
{
  "risk": "この食材と出品理由から想定される調理上のリスク（臭み・小骨・傷み・水分など）を1〜2文で簡潔に",
  "avoid": "そのリスクを取り除く具体的な下処理・調理のコツを1〜2文で簡潔に",
  "menus": {
    "イタリアン": ["料理名1", "料理名2"],
    "和食": ["料理名1", "料理名2"],
    "居酒屋": ["料理名1", "料理名2"]
  },
  "steps": {
    "イタリアン": ["STEP1の内容", "STEP2の内容", "STEP3の内容"],
    "和食": ["STEP1の内容", "STEP2の内容", "STEP3の内容"],
    "居酒屋": ["STEP1の内容", "STEP2の内容", "STEP3の内容"]
  }
}`;

    const errors = [];

    const callModel = async (modelName) => {
      const cleanName = modelName.replace(/^models\//, "");
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${cleanName}:generateContent?key=${apiKey}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: {
              responseMimeType: "application/json",
              temperature: 0.4,
            },
          }),
        }
      );

      if (!res.ok) {
        const errText = await res.text();
        errors.push({ model: cleanName, status: res.status, error: errText });
        return null;
      }

      const data = await res.json();
      const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!rawText) {
        errors.push({ model: cleanName, error: "Empty response" });
        return null;
      }

      const cleaned = rawText.replace(/^```json\s*/i, "").replace(/```\s*$/, "").trim();
      return JSON.parse(cleaned);
    };

    // 1. まず推奨モデルを試す
    let parsed = await callModel("gemini-3.8-flash");

    // 2. ダメならこのAPIキーで利用可能なflash系モデルを自動取得して試す
    if (!parsed) {
      const listRes = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`
      );
      if (listRes.ok) {
        const listData = await listRes.json();
        const available = (listData.models || [])
          .filter(
            (m) =>
              m.supportedGenerationMethods?.includes("generateContent") &&
              /flash/i.test(m.name) &&
              !/embedding|tts|audio|image|vision|lite-001/i.test(m.name)
          )
          .map((m) => m.name.replace(/^models\//, ""))
          .filter((name) => name !== "gemini-3.8-flash")
          .reverse();

        for (const model of available.slice(0, 3)) {
          parsed = await callModel(model);
          if (parsed) break;
        }
      } else {
        errors.push({ step: "listModels", status: listRes.status, error: await listRes.text() });
      }
    }

    if (parsed) {
      return {
        statusCode: 200,
        headers: {
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": "*",
        },
        body: JSON.stringify({ ...parsed, aiPowered: true }),
      };
    }

    return {
      statusCode: 500,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ error: "All models failed", details: errors }),
    };
  } catch (err) {
    return {
      statusCode: 500,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ error: err.message }),
    };
  }
};
