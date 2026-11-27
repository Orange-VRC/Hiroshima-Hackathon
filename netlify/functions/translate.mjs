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
以下の出品食材を、飲食店の料理長が迷わず仕入れて調理できるよう翻訳し、指定のJSON形式のみで出力してください。

【出品情報】
- カテゴリ: ${category}
- 品名: ${name}
- 産地: ${origin}
- 重量: ${kg}kg / 卸値: ${price}円
- 市場に出せない理由（出品者記載）: ${reason || "規格外・未利用品"}
- 安全区分: ${isCookOnly ? "要加熱（生食不可）" : "生食可"}
- アレルギー等: ${allergen || "特記なし"}

${safetyRule}
※カテゴリ（${category}）と品名（${name}）に完全に合わせて回答してください（野菜や果物に魚の下処理を書かないこと）。
※食品表示法・薬機法に抵触する「病気が治る」「〇〇に効く」等の表現は禁止です。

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

    const models = ["gemini-2.5-flash", "gemini-2.0-flash"];
    let lastError = null;

    for (const model of models) {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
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
        lastError = await res.text();
        continue;
      }

      const data = await res.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!text) {
        lastError = "Empty response from Gemini";
        continue;
      }

      const parsed = JSON.parse(text);
      return {
        statusCode: 200,
        headers: {
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": "*",
        },
        body: JSON.stringify({ ...parsed, aiPowered: true }),
      };
    }

    throw new Error(lastError || "All Gemini models failed");
  } catch (err) {
    return {
      statusCode: 500,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ error: err.message }),
    };
  }
};
