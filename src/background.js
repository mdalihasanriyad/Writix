// Writix Service Worker - API Communication Handler

chrome.runtime.onInstalled.addListener(() => {
  console.log("Writix Extension Installed!");
  // Set default settings
  chrome.storage.local.get(["enabled", "tone", "apiProvider"], (result) => {
    if (result.enabled === undefined) {
      chrome.storage.local.set({ enabled: true });
    }
    if (result.tone === undefined) {
      chrome.storage.local.set({ tone: "professional" });
    }
    if (result.apiProvider === undefined) {
      chrome.storage.local.set({ apiProvider: "gemini" });
    }
  });
});

// Listen for messages from content script or popup
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request && request.type === "CORRECT_TEXT") {
    handleCorrection(request.text, request.tone)
      .then(result => {
        try {
          sendResponse(result);
        } catch (e) {
          console.warn("Writix: Failed to send response (port may have closed):", e);
        }
      })
      .catch(error => {
        console.error("Writix: Correction failed:", error);
        try {
          sendResponse({ success: false, error: error.message || "An unknown error occurred." });
        } catch (e) {
          console.warn("Writix: Failed to send error response (port may have closed):", e);
        }
      });
    return true; // Keep message channel open for async response
  }
  
  if (request && request.type === "GET_CSS") {
    handleGetCss()
      .then(result => {
        try {
          sendResponse(result);
        } catch (e) {
          console.warn("Writix: Failed to send CSS response:", e);
        }
      })
      .catch(error => {
        console.error("Writix: Failed to get CSS:", error);
        try {
          sendResponse({ success: false, error: error.message });
        } catch (e) {
          console.warn("Writix: Failed to send CSS error response:", e);
        }
      });
    return true; // Keep message channel open for async response
  }
});



async function handleCorrection(text, tone) {
  if (!text || text.trim() === "") {
    throw new Error("No text was provided for correction.");
  }

  // Retrieve settings
  const settings = await new Promise((resolve) => {
    chrome.storage.local.get(["apiKey", "apiProvider", "apiModel"], (result) => {
      resolve(result);
    });
  });

  const apiKey = settings.apiKey;
  const provider = settings.apiProvider || "gemini";
  const defaultModel = provider === "gemini" ? "gemini-2.5-flash" : "gpt-4o-mini";
  const apiModel = settings.apiModel || defaultModel;

  if (!apiKey || apiKey.trim() === "") {
    throw new Error("API Key is missing. Click the Writix icon in the toolbar and configure your API key.");
  }

  // Define tone prompt guidance
  let toneGuidance = "";
  if (tone === "formal") {
    toneGuidance = "Use academic, structured, and elegant vocabulary. Avoid contractions and slang. Ensure the sentences flow formally.";
  } else if (tone === "casual") {
    toneGuidance = "Use friendly, conversational, and natural vocabulary suitable for chat, social media, or friendly emails. Keep it warm, polite, and relaxed.";
  } else {
    // Professional (default)
    toneGuidance = "Use business-appropriate, clear, concise, and polished vocabulary. Suitable for official emails, resumes, and professional writing. Maintain a respectful and objective tone.";
  }

  const systemInstruction = `You are Writix, an elite AI writing and grammar assistant.
Your job is to analyze the provided text, correct all grammar and spelling errors, and optimize flow, clarity, and readability.
Keep the original meaning intact and do not add extra information or answer the text like a prompt.
Apply the following tone constraint: "${toneGuidance}".

You must output your response in raw JSON format. Do not enclose the output in markdown code blocks like \`\`\`json. Return ONLY the JSON object.
To ensure ultra-low latency and fast responses, keep your output as short as possible.
The JSON must follow this exact schema:
{
  "correctedText": "The fully corrected and polished version of the original text, preserving original formatting and newlines.",
  "explanation": "A extremely short summary of 2 to 4 words max (e.g., 'Fixed spelling, updated verb').",
  "changes": [
    {
      "original": "the exact word or phrase that was wrong",
      "corrected": "the exact replacement word or phrase",
      "type": "grammar" or "spelling" or "clarity"
    }
  ]
}
Limit the "changes" array to at most 3 major corrections. If there are no corrections, return an empty array. Do not generate unnecessary entries.`;

  if (provider === "gemini") {
    return await callGeminiAPI(apiKey, apiModel, text, systemInstruction);
  } else {
    return await callOpenAIAPI(apiKey, apiModel, text, systemInstruction);
  }
}

async function callGeminiAPI(apiKey, model, text, systemInstruction) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

  // Combine instructions and text for prompt, Gemini supports systemInstruction field natively in v1beta
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            { text: `Original text to fix: "${text}"` }
          ]
        }
      ],
      systemInstruction: {
        parts: [
          { text: systemInstruction }
        ]
      },
      generationConfig: {
        responseMimeType: "application/json",
        temperature: 0.3
      }
    })
  });

  if (!response.ok) {
    const errData = await response.json().catch(() => ({}));
    const errMsg = errData.error?.message || `HTTP error! Status: ${response.status}`;
    throw new Error(`Gemini API Error: ${errMsg}`);
  }

  const data = await response.json();
  const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text;
  
  if (!rawText) {
    throw new Error("Empty response received from Gemini API.");
  }

  return parseAIResponse(rawText);
}

async function callOpenAIAPI(apiKey, model, text, systemInstruction) {
  const url = "https://api.openai.com/v1/chat/completions";

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model: model,
      messages: [
        { role: "system", content: systemInstruction },
        { role: "user", content: `Please correct the following text:\n\n${text}` }
      ],
      response_format: { type: "json_object" },
      temperature: 0.3
    })
  });

  if (!response.ok) {
    const errData = await response.json().catch(() => ({}));
    const errMsg = errData.error?.message || `HTTP error! Status: ${response.status}`;
    throw new Error(`OpenAI API Error: ${errMsg}`);
  }

  const data = await response.json();
  const rawText = data.choices?.[0]?.message?.content;

  if (!rawText) {
    throw new Error("Empty response received from OpenAI API.");
  }

  return parseAIResponse(rawText);
}

function parseAIResponse(rawText) {
  try {
    // Strip markdown code block markers if the model ignored the instructions
    let cleanText = rawText.trim();
    if (cleanText.startsWith("```")) {
      cleanText = cleanText.replace(/^```(json)?/, "").replace(/```$/, "").trim();
    }
    
    const parsed = JSON.parse(cleanText);
    
    // Ensure all required fields exist
    return {
      success: true,
      correctedText: parsed.correctedText || "",
      explanation: parsed.explanation || "Text polished successfully.",
      changes: Array.isArray(parsed.changes) ? parsed.changes : []
    };
  } catch (err) {
    console.error("JSON parsing error on response:", rawText, err);
    throw new Error("Failed to parse the grammar correction response. The model did not return valid JSON.");
  }
}

let cachedCssText = "";

async function handleGetCss() {
  if (cachedCssText) {
    return { success: true, css: cachedCssText };
  }
  
  try {
    const url = chrome.runtime.getURL("content.css");
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Failed to load content.css: ${response.status}`);
    }
    cachedCssText = await response.text();
    return { success: true, css: cachedCssText };
  } catch (err) {
    console.error("Error fetching content.css:", err);
    throw err;
  }
}

