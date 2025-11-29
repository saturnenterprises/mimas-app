// Gemini API Logic for Mobile App

const GEMINI_MODEL = 'gemini-2.5-flash-lite';

// Call Gemini API
async function callGemini(prompt, apiKey) {
    if (!apiKey) {
        throw new Error('Gemini API Key is missing.');
    }

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${apiKey}`;

    const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }]
        })
    });

    if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(`Gemini API Error: ${response.status} ${errorData.error?.message || ''}`);
    }

    const data = await response.json();
    return data.candidates?.[0]?.content?.parts?.[0]?.text || '';
}

// Synthesize results (Pure LLM Analysis)
async function synthesizeResults(text, author, apiKey) {
    const authorContext = author ? `
    Author Context:
    - Handle: ${author.handle}
    - Verified: ${author.verified ? "Yes" : "No"}
    - Name: ${author.name}
    ` : "Author Context: Unknown";

    const prompt = `
    Analyze the following tweet for accuracy and credibility.
    
    Tweet: "${text}"
    
    ${authorContext}
    
    Task:
    1. Determine the verdict. Choose ONE of the following categories:
       - "True" (Factually accurate)
       - "Likely True" (Probable, but lacks definitive proof)
       - "Unverified" (Insufficient evidence, or a random account making a wild claim)
       - "Likely False" (Dubious, lacks context, or suspicious)
       - "False" (Demonstrably incorrect)
       
    2. Logic for "Unverified":
       - If the author is NOT verified (no blue check) AND the claim is sensational, controversial, or lacks sources, default to "Unverified" or "Likely False".
       - Be skeptical of "random accounts".
       
    3. Write a 1-2 sentence summary explaining the verdict.
    
    Output Format (JSON):
    {
      "verdict": "Category Name",
      "summary": "..."
    }
  `;

    try {
        const responseText = await callGemini(prompt, apiKey);
        // Clean up markdown code blocks if present
        const jsonStr = responseText.replace(/```json/g, '').replace(/```/g, '').trim();
        const result = JSON.parse(jsonStr);
        return {
            verdict: result.verdict,
            summary: result.summary,
            sources: [] // No external sources
        };
    } catch (e) {
        console.error('Synthesis failed:', e);
        return {
            verdict: 'Error',
            summary: 'Failed to analyze text.',
            sources: []
        };
    }
}

// Main Agent Function
export async function verifyClaim(payload, apiKey) {
    // Payload can be just text (string) or object { text, author }
    const text = typeof payload === 'string' ? payload : payload.text;
    const author = typeof payload === 'object' ? payload.author : null;

    try {
        // Direct LLM Verification
        const result = await synthesizeResults(text, author, apiKey);

        return {
            claim: text.substring(0, 100),
            ...result
        };

    } catch (error) {
        console.error('Agent verification failed:', error);
        return {
            error: error.message
        };
    }
}

// Chat with Agent
export async function chatWithAgent(question, context, apiKey) {
    try {
        const prompt = `
      You are a helpful fact-checking assistant.
      
      Context:
      Tweet: "${context.tweetText}"
      Initial Analysis: ${JSON.stringify(context.analysis)}
      Deep Verification Findings: "${context.agentResult}"
      
      User Question: "${question}"
      
      Answer the user's question based on the context provided. Be concise, objective, and helpful.
    `;

        const reply = await callGemini(prompt, apiKey);
        return { reply };
    } catch (error) {
        console.error('Chat error:', error);
        return { error: error.message };
    }
}
