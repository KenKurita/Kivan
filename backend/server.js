const path = require('path');
const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');
const mongoose = require('mongoose');

// Load environment variables: first from server.js directory, then from cwd
const envPath = path.join(__dirname, '.env');
dotenv.config({ path: envPath });
if (!process.env.GEMINI_API_KEY) {
  dotenv.config(); // fallback: load .env from current working directory
}

// Gemini client and content helpers - loaded dynamically (package is ESM)
let gemini = null;
let contentHelpers = null;
async function getGemini() {
  if (gemini) return gemini;
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) throw new Error('GEMINI_API_KEY is not set');
  const mod = await import('@google/genai');
  const { GoogleGenAI, createUserContent, createPartFromBase64, createPartFromText } = mod;
  gemini = new GoogleGenAI({ apiKey });
  contentHelpers = { createUserContent, createPartFromBase64, createPartFromText };
  return gemini;
}
async function getContentHelpers() {
  if (!contentHelpers) await getGemini();
  return contentHelpers;
}

const app = express();

// CORS configuration - must be before other middleware
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, Authorization');
  if (req.method === 'OPTIONS') {
    return res.sendStatus(200);
  }
  next();
});

// Also use cors middleware as backup
app.use(cors({
  origin: '*',
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'Origin', 'X-Requested-With', 'Accept'],
}));

// Middleware - allow larger payloads for Gemini attachments (base64 images/PDFs)
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// MongoDB connection - force DB name to match where kivan0 lives
const connectDB = async () => {
  try {
    const uri = process.env.MONGODB_URI || 'mongodb://localhost:27017/kivan0';
    const dbName = process.env.MONGO_DB_NAME || 'kivan0';

    const conn = await mongoose.connect(uri, { dbName });
    console.log(`✅ MongoDB Connected: ${conn.connection.host}, db: ${dbName}`);
  } catch (error) {
    console.error('❌ Database connection error:', error.message);
    process.exit(1);
  }
};

// Connect to database
connectDB();

// Schema for kivan0 collection
// Note: the Atlas field holding the response text is `result`
const KivanSchema = new mongoose.Schema(
  {
    searchKey: String,
    // store the text you want to return (e.g. "Kona says ruff")
    result: String,
  },
  { collection: 'kivan0' } // force this model to use the kivan0 collection
);

const Kivan = mongoose.model('Kivan', KivanSchema);

// Health check route
app.get('/api/health', (req, res) => {
  res.json({
    message: 'Server is running!',
    timestamp: new Date().toISOString(),
    database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
  });
});

// Kivan data endpoint - fetch all documents from kivan0 collection
app.get('/api/kivan-data', async (req, res) => {
  try {
    const result = await Kivan.find({});
    console.log(`✅ Fetched ${result.length} documents from kivan0 collection`);
    res.status(200).json(result);
  } catch (error) {
    console.error('❌ Error fetching from kivan0:', error);
    res.status(500).json({
      message: 'Error fetching from kivan0',
      error: error.message,
    });
  }
});

// Search endpoint - uses Kivan model (searchKey → result)
app.get('/api/search', async (req, res) => {
  try {
    const { term } = req.query;
    const value = typeof term === 'string' ? term.trim() : '';

    if (!value) {
      return res.status(400).send('Search term is required');
    }

    // This is the query you'd send from your API
    const query = { searchKey: value };

    console.log('=== Search Query ===');
    console.log('Search Term:', value);
    console.log('Query Object:', query);

    // Use the Kivan model instead of the raw driver
    const doc = await Kivan.findOne(query);

    console.log('Query Result:', doc);

    if (doc) {
      console.log('Found result:', doc.result);
      console.log('===================');
      // IMPORTANT: Access `result`, not `message`
      res.send(doc.result);
    } else {
      console.log('No document found');
      console.log('===================');
      // Return "nothing was found" message
      res.send('nothing was found based on that search');
    }
  } catch (error) {
    console.error('Search error:', error);
    res.status(500).send(`Error performing search: ${error.message}`);
  }
});

// Save Gemini response to MongoDB with numerical key (0, 1, 2, ...)
app.post('/api/gemini-save', async (req, res) => {
  try {
    const { content } = req.body;
    const text = (typeof content === 'string' ? content : '').trim();
    if (!text) {
      return res.status(400).json({ error: 'No content to save', message: 'Send { content: "<gemini response>" }' });
    }

    const posts = await Kivan.find({ searchKey: /^\d+$/ });
    let nextIndex = 0;
    for (const doc of posts) {
      const n = parseInt(doc.searchKey, 10);
      if (!Number.isNaN(n)) nextIndex = Math.max(nextIndex, n + 1);
    }
    const key = String(nextIndex);

    await Kivan.create({ searchKey: key, result: text });
    console.log(`✅ Saved to MongoDB as key "${key}"`);
    res.status(201).json({ key, message: `Saved as ${key}` });
  } catch (error) {
    console.error('❌ Gemini save error:', error);
    res.status(500).json({
      error: 'Failed to save to MongoDB',
      message: error?.message ?? String(error),
    });
  }
});

// Pull all data relating to a subject from MongoDB posts, send to Gemini for extraction
app.post('/api/gemini-pull-by-subject', async (req, res) => {
  try {
    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey) {
      return res.status(500).json({
        error: 'Gemini API key not configured',
        message: 'Set GEMINI_API_KEY in backend/.env',
      });
    }

    const { subject } = req.body;
    const subjectStr = (typeof subject === 'string' ? subject : '').trim();
    if (!subjectStr) {
      return res.status(400).json({
        error: 'Subject required',
        message: 'Send { subject: "e.g. Sarah Ferguson" }',
      });
    }

    const docs = await Kivan.find({}).sort({ searchKey: 1 });
    const postsText = docs
      .map((d, i) => `[Post ${d.searchKey ?? i}]\n${(d.result || '').trim()}`)
      .filter(Boolean)
      .join('\n\n---\n\n');

    const prompt = `Below are saved posts from our database. Extract and summarize ALL information relating to the following subject: "${subjectStr}". Be thorough. If nothing in the posts relates to this subject, say so clearly.\n\n--- Posts ---\n\n${postsText || '(No posts in database yet.)'}`;

    const ai = await getGemini();
    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: prompt,
    });

    const text = response?.text ?? (response?.candidates?.[0]?.content?.parts?.[0]?.text ?? '');
    res.json({ text, subject: subjectStr });
  } catch (error) {
    console.error('Gemini pull-by-subject error:', error);
    res.status(500).json({
      error: 'Failed to pull data by subject',
      message: error?.message ?? String(error),
    });
  }
});

// Gemini API - generate content (text and/or document/image attachments)
app.post('/api/gemini', async (req, res) => {
  try {
    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey) {
      return res.status(500).json({
        error: 'Gemini API key not configured',
        message: 'Set GEMINI_API_KEY in backend/.env',
      });
    }

    const ai = await getGemini();
    const helpers = await getContentHelpers();
    const { createUserContent, createPartFromBase64, createPartFromText } = helpers;

    const { prompt, model, attachments } = req.body;
    const textPrompt = typeof prompt === 'string' && prompt.trim()
      ? prompt.trim()
      : 'Describe or summarize the attached content.';
    const modelId = model || 'gemini-2.5-flash';

    const attachmentList = Array.isArray(attachments) ? attachments : [];
    const parts = [];

    for (const att of attachmentList) {
      const b64 = typeof att.base64 === 'string' ? att.base64.trim() : '';
      const mime = (typeof att.mimeType === 'string' ? att.mimeType : 'application/octet-stream').trim();
      if (b64) parts.push(createPartFromBase64(b64, mime));
    }

    parts.push(createPartFromText(textPrompt));
    const contents = createUserContent(parts);

    const response = await ai.models.generateContent({
      model: modelId,
      contents,
    });

    const text = response?.text ?? (response?.candidates?.[0]?.content?.parts?.[0]?.text ?? '');
    res.json({ text, model: modelId });
  } catch (error) {
    console.error('Gemini error:', error);
    res.status(500).json({
      error: 'Gemini request failed',
      message: error?.message ?? String(error),
    });
  }
});

// Basic route
app.get('/api', (req, res) => {
  res.json({ message: 'API is ready. Add your routes here.' });
});

const PORT = process.env.PORT || 5000;

const server = app.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT}`);
  console.log(`📡 Environment: ${process.env.NODE_ENV || 'development'}`);
  const hasGemini = (process.env.GEMINI_API_KEY || '').trim().length > 0;
  console.log(hasGemini ? '✅ Gemini API key: loaded' : '⚠️  Gemini API key: not set (add GEMINI_API_KEY to backend/.env)');
});

// Handle server errors
server.on('error', (error) => {
  if (error.code === 'EADDRINUSE' || error.code === 'EPERM') {
    console.error(`❌ Port ${PORT} is already in use or permission denied.`);
    console.error(`   Try using a different port: PORT=5002 npm run dev`);
    console.error(`   Or stop the process using port ${PORT}`);
  } else {
    console.error('❌ Server error:', error);
  }
  process.exit(1);
});
