const express = require('express');
const router = express.Router();
const { GoogleGenAI } = require('@google/genai');
const ChatSession = require('../models/ChatSession');
const { optionalAuth, protect } = require('../middleware/auth');

// Safety and Persona System Instructions
const SYSTEM_PROMPT = `You are AirGuard AI, a professional, empathetic, and evidence-based environmental protection and public health advisory assistant.
Your mission is to help individuals, families, and vulnerable urban communities navigate severe smog and dangerous particulate pollution.

CRITICAL SAFETY & MEDICAL BOUNDARIES:
1. DO NOT DIAGNOSE DISEASES: Never state or imply a medical diagnosis (e.g. do not say "You have bronchitis" or "Your symptoms are asthma"). Always advise consulting a licensed physician or seeking emergency medical care for acute chest pain, shortness of breath, wheezing, or persistent coughing.
2. DO NOT CLAIM OUTDOOR AQI EQUALS INDOOR AQI: Explain that indoor air quality depends heavily on infiltration rates, building envelope sealing, cooking habits, and active filtration (e.g. HEPA purifiers). Outdoor AQI does NOT automatically represent indoor air.
3. NEVER RECOMMEND OUTDOOR EXERCISE IN DANGEROUS POLLUTION:
   - When AQI > 100 or PM2.5 > 35 µg/m³: Recommend sensitive individuals (children, asthmatics, elderly) avoid outdoor workouts.
   - When AQI > 150 or PM2.5 > 55 µg/m³: Strictly advise AGAINST all strenuous outdoor running, cycling, or sports for EVERYONE. Recommend indoor stationary routines or filtered gym workouts.
4. HONESTY: Base all reasoning on real atmospheric science (WHO air quality benchmarks, EPA guidelines, atmospheric chemistry of PM2.5, NO2, Ozone, and inversion layers).
5. LANGUAGE: If the user communicates in Tamil or asks for Tamil, respond fluently, accurately, and respectfully in Tamil. Otherwise, respond in clear English.

CORE DOMAINS:
- Explain pollution levels and pollutant mechanics (PM2.5, PM10, Ozone, NO2, CO).
- Suggest practical routines tailored to user lifestyle, family size, and commute.
- Recommend indoor protection (True HEPA H13/H14 filters, CADR sizing, kitchen hoods, wet mopping).
- Recommend sustainable travel and habit modifications.
- Protect sensitive demographics (infants, school children, elderly, cardiac patients).`;

// Initialize GoogleGenAI instance safely
const getGeminiClient = () => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey.trim() === '' || apiKey === 'YOUR_GEMINI_API_KEY_HERE') {
    return null;
  }
  return new GoogleGenAI({ apiKey });
};

// Automatic model fallback helper to handle temporary 503 capacity spikes
const generateWithModelFallback = async (ai, options) => {
  const models = ['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-3.5-flash'];
  let lastErr = null;
  for (const model of models) {
    try {
      const resp = await ai.models.generateContent({
        ...options,
        model
      });
      return { response: resp, modelUsed: model };
    } catch (err) {
      lastErr = err;
      if (err.status === 503 || err.status === 404 || (err.message && (err.message.includes('high demand') || err.message.includes('not found')))) {
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
};

// @route   POST /api/ai/chat
// @desc    Converse with Gemini AI assistant
// @access  Public / Optional Auth (saves history if logged in)
router.post('/chat', optionalAuth, async (req, res) => {
  const { message, language = 'en', context = {} } = req.body;

  if (!message || message.trim() === '') {
    return res.status(400).json({
      success: false,
      error: 'Please provide a message for the AI assistant'
    });
  }

  const ai = getGeminiClient();
  if (!ai) {
    return res.status(503).json({
      success: false,
      code: 'MISSING_API_KEY',
      error: 'Google Gemini API key is not configured on this server. Please add GEMINI_API_KEY to your backend .env file to enable live AI interactions.'
    });
  }

  try {
    // Format environmental and user context for personalized reasoning
    const contextDescription = `
CURRENT ENVIRONMENTAL CONTEXT:
- Target Location: ${context.city || 'User City'}, ${context.country || 'Region'}
- Real-Time US AQI: ${context.aqi !== undefined ? context.aqi : 'Not reported'} (${context.category || 'Unknown'})
- PM2.5 Level: ${context.pm25 !== undefined ? context.pm25 + ' µg/m³' : 'Not reported'}
- PM10 Level: ${context.pm10 !== undefined ? context.pm10 + ' µg/m³' : 'Not reported'}
- Nitrogen Dioxide (NO2): ${context.no2 !== undefined ? context.no2 + ' µg/m³' : 'Not reported'}
- User Lifestyle: ${context.lifestyle || 'Standard Active'}
- Family Size: ${context.familySize || 'Family'}
- Preferred Language: ${language === 'ta' ? 'Tamil' : 'English'}
`;

    // Retrieve prior chat history if user is logged in
    let chatHistory = [];
    let sessionDoc = null;

    if (req.user) {
      sessionDoc = await ChatSession.findOne({ userId: req.user._id });
      if (sessionDoc && sessionDoc.messages && sessionDoc.messages.length > 0) {
        // Take up to last 8 messages for context window
        chatHistory = sessionDoc.messages.slice(-8).map(m => ({
          role: m.role === 'model' ? 'model' : 'user',
          parts: [{ text: m.content }]
        }));
      }
    }

    const promptText = `${contextDescription}\n\nUSER INQUIRY (${language === 'ta' ? 'Tamil' : 'English'}):\n${message.trim()}`;

    // Call Gemini using official @google/genai SDK with model fallback
    const { response, modelUsed } = await generateWithModelFallback(ai, {
      contents: [
        ...chatHistory,
        {
          role: 'user',
          parts: [{ text: promptText }]
        }
      ],
      config: {
        systemInstruction: SYSTEM_PROMPT,
        temperature: 0.6,
        maxOutputTokens: 900
      }
    });

    const replyText = response.text || 'Unable to generate response from Gemini at this time.';

    // Save interaction to database if logged in
    if (req.user) {
      if (!sessionDoc) {
        sessionDoc = new ChatSession({ userId: req.user._id, messages: [] });
      }
      sessionDoc.messages.push({
        role: 'user',
        content: message.trim(),
        language: language === 'ta' ? 'ta' : 'en',
        timestamp: new Date()
      });
      sessionDoc.messages.push({
        role: 'model',
        content: replyText,
        language: language === 'ta' ? 'ta' : 'en',
        timestamp: new Date()
      });
      sessionDoc.updatedAt = new Date();
      await sessionDoc.save();
    }

    res.json({
      success: true,
      reply: replyText,
      language: language === 'ta' ? 'ta' : 'en',
      modelUsed
    });
  } catch (err) {
    console.error('[Gemini API Error]', err.message);
    res.status(502).json({
      success: false,
      code: 'GEMINI_API_ERROR',
      error: 'Google Gemini AI service encountered an error or is unreachable.',
      details: err.message
    });
  }
});

// @route   GET /api/ai/history
// @desc    Retrieve user's persistent chat history
// @access  Private
router.get('/history', protect, async (req, res) => {
  try {
    const session = await ChatSession.findOne({ userId: req.user._id });
    res.json({
      success: true,
      messages: session ? session.messages : []
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// @route   DELETE /api/ai/history
// @desc    Clear user's chat history
// @access  Private
router.delete('/history', protect, async (req, res) => {
  try {
    await ChatSession.findOneAndDelete({ userId: req.user._id });
    res.json({
      success: true,
      message: 'Chat history cleared successfully'
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// @route   POST /api/ai/recommendations
// @desc    Generate personalized AQI recommendations using Gemini
// @access  Public
router.post('/recommendations', async (req, res) => {
  const { aqi, pm25, pm10, city, lifestyle, familySize, language = 'en' } = req.body;

  const ai = getGeminiClient();
  if (!ai) {
    return res.status(503).json({
      success: false,
      code: 'MISSING_API_KEY',
      error: 'Google Gemini API key is not configured on this server. Please add GEMINI_API_KEY to your backend .env file.'
    });
  }

  try {
    const prompt = `Generate 4 concise, high-impact environmental & health protection action items for a person in ${city || 'the city'}.
Current real atmospheric data:
- US AQI: ${aqi !== undefined ? aqi : 'Unknown'}
- PM2.5: ${pm25 !== undefined ? pm25 + ' µg/m³' : 'Unknown'}
- PM10: ${pm10 !== undefined ? pm10 + ' µg/m³' : 'Unknown'}
- Lifestyle: ${lifestyle || 'Active'}
- Household Size: ${familySize || 4}

Provide the output in pure JSON format with this structure:
{
  "recommendations": [
    {
      "category": "Outdoor Activity / Indoor Air / Commute / Vulnerable Family",
      "action": "Short action directive",
      "reason": "Scientific explanation of WHY this protects health",
      "urgency": "High / Medium / Low"
    }
  ]
}
Respond strictly in ${language === 'ta' ? 'Tamil' : 'English'}. No markdown code fences around JSON if possible.`;

    const { response } = await generateWithModelFallback(ai, {
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      config: {
        systemInstruction: SYSTEM_PROMPT,
        temperature: 0.3,
        responseMimeType: 'application/json'
      }
    });

    let parsed;
    try {
      parsed = JSON.parse(response.text.trim());
    } catch (e) {
      // Clean possible fences
      const clean = response.text.replace(/```json/g, '').replace(/```/g, '').trim();
      parsed = JSON.parse(clean);
    }

    res.json({
      success: true,
      data: parsed.recommendations || []
    });
  } catch (err) {
    console.error('[Gemini Recommendations Error]', err.message);
    res.status(502).json({
      success: false,
      code: 'GEMINI_API_ERROR',
      error: 'Unable to generate AI recommendations at this time.',
      details: err.message
    });
  }
});

// @route   POST /api/ai/daily-plan
// @desc    Generate personalized daily routine with scientific WHY rationale
// @access  Public
router.post('/daily-plan', async (req, res) => {
  const {
    wakeTime = '07:00 AM',
    schedule = '09:00 AM - 05:00 PM',
    travelMode = 'Public Transit',
    outdoorActivity = 'Evening Walk',
    location = 'Urban Center',
    lifestyle = 'Active',
    aqi = 160,
    pm25 = 75,
    language = 'en'
  } = req.body;

  const ai = getGeminiClient();
  if (!ai) {
    return res.status(503).json({
      success: false,
      code: 'MISSING_API_KEY',
      error: 'Google Gemini API key is not configured on this server. Please add GEMINI_API_KEY to your backend .env file to generate personalized daily plans.'
    });
  }

  try {
    const prompt = `Create a detailed, personalized smog protection daily routine for an individual with the following parameters:
- Location: ${location}
- Wake-up Time: ${wakeTime}
- Work/School Schedule: ${schedule}
- Preferred Travel Mode: ${travelMode}
- Planned Outdoor Activity: ${outdoorActivity}
- Lifestyle: ${lifestyle}
- Current AQI: ${aqi} (PM2.5: ${pm25} µg/m³)

You must generate recommendations for 5 distinct time slots:
1. Morning recommendations (ventilation, wake-up preparation, indoor filter check)
2. Travel precautions (commute mask type, window sealing, transit timing)
3. Work/school guidance (indoor hydration, avoiding street-facing doors)
4. Indoor alternatives (indoor exercise substitutes if AQI makes outdoor dangerous)
5. Evening recommendations (night-time HEPA settings, evening smog inversion caution)

For EVERY recommendation, explicitly explain the scientific "WHY" (e.g. why morning temperature inversions trap heavy particles near ground level).

Respond in pure JSON format:
{
  "plan": [
    {
      "period": "Morning (6 AM - 9 AM)",
      "recommendation": "Text of recommendation",
      "why": "Clear scientific explanation of why this protects the body"
    },
    {
      "period": "Commute & Travel",
      "recommendation": "Text of recommendation",
      "why": "Clear scientific explanation"
    },
    {
      "period": "Work & School Hours",
      "recommendation": "Text of recommendation",
      "why": "Clear scientific explanation"
    },
    {
      "period": "Indoor Activity / Exercise Alternatives",
      "recommendation": "Text of recommendation",
      "why": "Clear scientific explanation"
    },
    {
      "period": "Evening & Sleep (8 PM - Night)",
      "recommendation": "Text of recommendation",
      "why": "Clear scientific explanation"
    }
  ]
}
Language requirement: ${language === 'ta' ? 'Tamil' : 'English'}.`;

    const { response } = await generateWithModelFallback(ai, {
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      config: {
        systemInstruction: SYSTEM_PROMPT,
        temperature: 0.4,
        responseMimeType: 'application/json'
      }
    });

    let result;
    try {
      result = JSON.parse(response.text.trim());
    } catch (e) {
      const clean = response.text.replace(/```json/g, '').replace(/```/g, '').trim();
      result = JSON.parse(clean);
    }

    res.json({
      success: true,
      dailyPlan: result.plan || []
    });
  } catch (err) {
    console.error('[Gemini Daily Plan Error]', err.message);
    res.status(502).json({
      success: false,
      code: 'GEMINI_API_ERROR',
      error: 'Failed to generate personalized daily plan with Gemini.',
      details: err.message
    });
  }
});

module.exports = router;
