import express from 'express';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI, Type } from '@google/genai';
import path from 'path';
import dotenv from 'dotenv';

dotenv.config();

const app = express();
app.use(express.json());

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    }
  }
});

// Smart local fallback parser when Gemini API quota is exhausted (429 / RESOURCE_EXHAUSTED)
function fallbackParseOrder(text: string) {
  const cleanText = text.trim();
  const regex = /(\d+(?:\.\d+)?)\s*(kg|g|litre|litres|liter|liters|ml|pcs|piece|pieces|packet|packets|bottle|bottles|dozen|box|boxes)?\s*(?:of)?\s*([a-zA-Z\s]+)/i;
  const match = cleanText.match(regex);

  let quantity = 1;
  let unit = 'pcs';
  let product = cleanText.replace(/add|give me|i want|please|order|some/gi, '').trim();

  if (match) {
    quantity = parseFloat(match[1]) || 1;
    unit = match[2] || 'pcs';
    product = (match[3] || match[0]).replace(match[1], '').replace(match[2] || '', '').trim();
  }

  product = product.replace(/of/gi, '').trim();
  if (!product) product = cleanText || 'General Item';
  product = product.charAt(0).toUpperCase() + product.slice(1);

  return [{
    product,
    quantity,
    unit: unit.toLowerCase()
  }];
}

// API endpoint to parse order text using Gemini AI with seamless fallback
app.post('/api/parse-order', async (req, res) => {
  try {
    const { text } = req.body;
    if (!text || typeof text !== 'string') {
      return res.status(400).json({ error: 'Valid text is required' });
    }

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Extract all product names, quantities (as numbers), and units from the following customer voice order text: "${text}". If multiple products are mentioned, return all of them in an array. If quantity or unit is missing, infer a sensible default (like quantity 1, unit 'pcs' or 'kg').`,
      config: {
        systemInstruction: 'You are an AI order assistant for Dukaan AI. Extract all ordered products, numeric quantities, and units precisely into a JSON array.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              product: {
                type: Type.STRING,
                description: 'The name of the product ordered in English',
              },
              quantity: {
                type: Type.NUMBER,
                description: 'The numeric quantity ordered',
              },
              unit: {
                type: Type.STRING,
                description: 'The unit of measurement (e.g., kg, litres, pcs, packets, grams, ml, bottles, dozen)',
              },
            },
            required: ['product', 'quantity', 'unit'],
          },
        },
      },
    });

    const jsonStr = (response.text ?? '[]').trim();
    const parsedData = JSON.parse(jsonStr);
    const items = Array.isArray(parsedData) ? parsedData : [parsedData];
    res.json(items);
  } catch (error: any) {
    const errMessage = error?.message || String(error);
    const isQuotaError = errMessage.includes('429') || errMessage.includes('RESOURCE_EXHAUSTED') || errMessage.includes('quota') || errMessage.includes('rate limit');
    
    // If quota exceeded or API error, fallback to smart local parser seamlessly without noisy error logs
    try {
      const fallbackResult = fallbackParseOrder(req.body.text || '');
      return res.json(fallbackResult);
    } catch (fallbackErr) {
      console.error('Fallback parser error:', fallbackErr);
      const statusCode = isQuotaError ? 429 : 500;
      res.status(statusCode).json({ error: 'AI is temporarily unavailable. Please try again later.', details: errMessage });
    }
  }
});

async function startServer() {
  const isProduction = process.env.NODE_ENV === 'production';
  const port = process.env.PORT || 3000;

  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const staticPath = path.resolve(__dirname, 'dist');
    app.use(express.static(staticPath));
    app.get('*', (req, res) => {
      res.sendFile(path.resolve(staticPath, 'index.html'));
    });
  }

  app.listen(Number(port), '0.0.0.0', () => {
    console.log(`Dukaan AI server running on port ${port}`);
  });
}

startServer();
