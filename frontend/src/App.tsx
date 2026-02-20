import React, { useState, useEffect } from 'react';
import './App.css';

const API_URL = process.env.REACT_APP_API_URL || 'http://localhost:5002/api';

function App() {
  const [data, setData] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [responseFromServer, setResponseFromServer] = useState<string | null>(null);
  const [searchLoading, setSearchLoading] = useState(false);
  const [geminiQuestion, setGeminiQuestion] = useState('');
  const [geminiResponse, setGeminiResponse] = useState<string | null>(null);
  const [geminiLoading, setGeminiLoading] = useState(false);
  const [geminiError, setGeminiError] = useState<string | null>(null);
  const [geminiSaveLoading, setGeminiSaveLoading] = useState(false);
  const [geminiSaveMessage, setGeminiSaveMessage] = useState<string | null>(null);
  const [geminiSaveError, setGeminiSaveError] = useState<string | null>(null);
  const [geminiFiles, setGeminiFiles] = useState<File[]>([]);
  const [subject, setSubject] = useState('');
  const [subjectResponse, setSubjectResponse] = useState<string | null>(null);
  const [subjectLoading, setSubjectLoading] = useState(false);
  const [subjectError, setSubjectError] = useState<string | null>(null);

  // Fetch kivan0 collection data on component mount
  useEffect(() => {
    const fetchKivanData = async () => {
      try {
        setLoading(true);
        setError(null);

        console.log('=== Fetching Kivan Data ===');
        console.log('API URL:', `${API_URL}/kivan-data`);
        console.log('Request Method: GET');

        const response = await fetch(`${API_URL}/kivan-data`);

        console.log('Response Status:', response.status, response.statusText);
        console.log('Response Headers:', Object.fromEntries(response.headers.entries()));

        if (!response.ok) {
          const errorText = await response.text();
          console.error('Server Error Response:', errorText);
          throw new Error(`Failed to fetch data: ${response.status} ${response.statusText}`);
        }

        const json = await response.json();
        console.log('Response Data:', json);
        console.log('Response Data (formatted):', JSON.stringify(json, null, 2));
        const list = Array.isArray(json) ? json : [];
        console.log('Number of documents:', list.length);
        console.log('==========================');

        setData(list);
      } catch (err) {
        const errorMessage = err instanceof Error ? err.message : 'An error occurred';
        console.error('=== Frontend Error ===');
        console.error('Error Type:', err instanceof Error ? err.constructor.name : typeof err);
        console.error('Error Message:', errorMessage);
        console.error('Full Error Object:', err);
        console.error('====================');

        setError(errorMessage);
      } finally {
        setLoading(false);
      }
    };

    fetchKivanData();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!searchTerm.trim()) {
      setError('Please enter a search term');
      return;
    }

    setSearchLoading(true);
    setError(null);
    setResponseFromServer(null);

    // Prepare the search term for GET request
    const searchParam = encodeURIComponent(searchTerm.trim());
    const requestUrl = `${API_URL}/search?term=${searchParam}`;

    // Log the data being sent to MongoDB
    console.log('=== Frontend Request to MongoDB ===');
    console.log('API URL:', requestUrl);
    console.log('Request Method: GET');
    console.log('Search Term:', searchTerm.trim());
    console.log('Query Object:', { searchKey: searchTerm.trim() });
    console.log('Full URL with query:', requestUrl);
    console.log('===================================');

    try {
      const response = await fetch(requestUrl, {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
        },
      });

      // Log response status
      console.log('=== Server Response ===');
      console.log('Response Status:', response.status, response.statusText);
      console.log('Response Headers:', Object.fromEntries(response.headers.entries()));

      if (!response.ok) {
        const errorText = await response.text();
        console.error('Server Error Response:', errorText);
        throw new Error(`Search failed: ${response.status} ${response.statusText}`);
      }

      // Fetching from your backend API - response is plain text (the message)
      const data = await response.text();
      console.log('Response Message:', data);
      console.log('========================');

      // This sets your UI to display the message (e.g., "Kona says ruff")
      setResponseFromServer(data);
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'An error occurred';
      console.error('=== Frontend Error ===');
      console.error('Error Type:', err instanceof Error ? err.constructor.name : typeof err);
      console.error('Error Message:', errorMessage);
      console.error('Full Error Object:', err);
      console.error('====================');

      setError(errorMessage);
      setResponseFromServer(null);
    } finally {
      setSearchLoading(false);
    }
  };

  const readFileAsBase64 = (file: File): Promise<{ base64: string; mimeType: string }> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = reader.result as string;
        const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
        const mimeType = match ? match[1].trim() : file.type || 'application/octet-stream';
        const base64 = match ? match[2] : dataUrl;
        resolve({ base64, mimeType });
      };
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
  };

  const handleGeminiSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const hasPrompt = geminiQuestion.trim().length > 0;
    const hasFiles = geminiFiles.length > 0;
    if (!hasPrompt && !hasFiles) return;

    setGeminiLoading(true);
    setGeminiError(null);
    setGeminiResponse(null);

    try {
      const attachments: { base64: string; mimeType: string }[] = [];
      if (geminiFiles.length > 0) {
        for (const file of geminiFiles) {
          const { base64, mimeType } = await readFileAsBase64(file);
          attachments.push({ base64, mimeType });
        }
      }

      const response = await fetch(`${API_URL}/gemini`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: geminiQuestion.trim() || undefined,
          attachments: attachments.length > 0 ? attachments : undefined,
        }),
      });

      const json = await response.json().catch(() => ({}));

      if (!response.ok) {
        const isKeyError = json.error === 'Gemini API key not configured' || (json.message && json.message.includes('GEMINI_API_KEY'));
        const msg = isKeyError
          ? 'Gemini is not configured on the server. Add GEMINI_API_KEY to backend/.env (get a key at https://aistudio.google.com/apikey).'
          : (json.message || json.error || `Request failed: ${response.status}`);
        throw new Error(msg);
      }

      setGeminiResponse(json.text ?? '');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'An error occurred';
      setGeminiError(msg);
    } finally {
      setGeminiLoading(false);
    }
  };

  const handleSubjectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject.trim()) return;

    setSubjectLoading(true);
    setSubjectError(null);
    setSubjectResponse(null);

    try {
      const response = await fetch(`${API_URL}/gemini-pull-by-subject`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subject: subject.trim() }),
      });

      const json = await response.json().catch(() => ({}));

      if (!response.ok) {
        const isKeyError = json.error === 'Gemini API key not configured' || (json.message && json.message.includes('GEMINI_API_KEY'));
        const msg = isKeyError
          ? 'Gemini is not configured on the server. Add GEMINI_API_KEY to backend/.env'
          : (json.message || json.error || `Request failed: ${response.status}`);
        throw new Error(msg);
      }

      setSubjectResponse(json.text ?? '');
    } catch (err) {
      setSubjectError(err instanceof Error ? err.message : 'An error occurred');
    } finally {
      setSubjectLoading(false);
    }
  };

  const handleGeminiSaveToMongo = async () => {
    if (!(geminiResponse && geminiResponse.trim())) {
      setGeminiSaveError('Ask Gemini first, then save the response.');
      return;
    }
    setGeminiSaveLoading(true);
    setGeminiSaveError(null);
    setGeminiSaveMessage(null);
    try {
      const response = await fetch(`${API_URL}/gemini-save`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: geminiResponse.trim() }),
      });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(json.message || json.error || `Save failed: ${response.status}`);
      }
      setGeminiSaveMessage(json.message || `Saved as ${json.key}`);
    } catch (err) {
      setGeminiSaveError(err instanceof Error ? err.message : 'Failed to save');
    } finally {
      setGeminiSaveLoading(false);
    }
  };

  return (
    <div className="App">
      <header className="App-header">
        <h1>React + MongoDB App</h1>
        <p>Kivan0 Collection Data</p>
      </header>
      <main className="App-main">
        <div className="container">
          {/* Kivan Data Display */}
          <section className="kivan-section">
            <h2>Kivan0 Collection Data ({(data && data.length) || 0} documents)</h2>
            {loading ? (
              <p>Loading data...</p>
            ) : error ? (
              <div className="error-message">
                <p>Error: {error}</p>
              </div>
            ) : data.length === 0 ? (
              <p>No data found in kivan0 collection.</p>
            ) : (
              <div className="data-list">
                {data.map((doc, index) => (
                  <div key={doc._id?.toString?.() ?? doc._id ?? index} className="data-card">
                    <p><strong>ID:</strong> {typeof doc._id === 'object' ? JSON.stringify(doc._id) : doc._id}</p>
                    {/* Check for specific fields */}
                    {doc.test && <p><strong>Test Data:</strong> {JSON.stringify(doc.test)}</p>}
                    {doc.fuck_you && <p><strong>Fuck_you ID:</strong> {doc.fuck_you}</p>}
                    {/* Display all other fields */}
                    {Object.keys(doc).filter(key => key !== '_id' && key !== 'test' && key !== 'fuck_you').map(key => (
                      <p key={key}><strong>{key}:</strong> {JSON.stringify(doc[key])}</p>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Search Form */}
          <section className="search-section">
            <h2>Search</h2>
            <form onSubmit={handleSubmit} className="search-form">
              <div className="form-group">
                <label htmlFor="search">Search Key:</label>
                <input
                  type="text"
                  id="search"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="e.g., test"
                  disabled={searchLoading}
                  className="search-input"
                />
              </div>
              <button type="submit" disabled={searchLoading} className="submit-button">
                {searchLoading ? 'Searching...' : 'Submit'}
              </button>
            </form>

            {responseFromServer && (
              <div className="result-message">
                <p>{responseFromServer}</p>
              </div>
            )}
          </section>

          {/* Pull by Subject (Gemini + MongoDB) */}
          <section className="subject-section">
            <h2>Pull data by subject from Gemini posts</h2>
            <p className="section-hint">Enter a subject (e.g. Sarah Ferguson, xyz). Gemini will extract all related info from saved posts in MongoDB.</p>
            <form onSubmit={handleSubjectSubmit} className="search-form">
              <div className="form-group">
                <label htmlFor="subject">Subject:</label>
                <input
                  type="text"
                  id="subject"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="e.g. Sarah Ferguson, xyz"
                  disabled={subjectLoading}
                  className="search-input"
                />
              </div>
              <button type="submit" disabled={subjectLoading} className="submit-button">
                {subjectLoading ? 'Pulling...' : 'Submit'}
              </button>
            </form>
            {subjectError && (
              <div className="error-message">
                <p>{subjectError}</p>
              </div>
            )}
            {subjectResponse != null && (
              <div className="form-group">
                <label>Data relating to &quot;{subject.trim()}&quot;:</label>
                <div
                  className="response-box response-box-scroll"
                  role="region"
                  aria-label="Subject extraction result"
                >
                  {subjectResponse}
                </div>
              </div>
            )}
          </section>

          {/* Gemini Test */}
          <section className="gemini-section">
            <h2>Gemini Test</h2>
            <p className="section-hint">Ask a question and/or attach documents or images. Gemini will use both.</p>
            <form onSubmit={handleGeminiSubmit} className="search-form">
              <div className="form-group">
                <label htmlFor="gemini-question">Question:</label>
                <textarea
                  id="gemini-question"
                  value={geminiQuestion}
                  onChange={(e) => setGeminiQuestion(e.target.value)}
                  placeholder="Ask Gemini anything... (or describe what you want from the attachments)"
                  rows={3}
                  disabled={geminiLoading}
                  className="search-input"
                />
              </div>
              <div className="form-group">
                <label htmlFor="gemini-files">Documents / attachments:</label>
                <input
                  id="gemini-files"
                  type="file"
                  multiple
                  accept="image/*,.pdf,application/pdf,.txt,text/plain,.csv,.json,application/json"
                  onChange={(e) => setGeminiFiles(Array.from(e.target.files || []))}
                  disabled={geminiLoading}
                  className="search-input"
                />
                {geminiFiles.length > 0 && (
                  <p className="file-hint">
                    {geminiFiles.length} file{geminiFiles.length !== 1 ? 's' : ''} selected: {geminiFiles.map((f) => f.name).join(', ')}
                  </p>
                )}
              </div>
              <button
                type="submit"
                disabled={geminiLoading || (!geminiQuestion.trim() && geminiFiles.length === 0)}
                className="submit-button gemini-button"
              >
                {geminiLoading ? 'Asking...' : 'Ask Gemini'}
              </button>
            </form>
            {geminiError && (
              <div className="error-message">
                <p>{geminiError}</p>
              </div>
            )}
            <div className="form-group">
              <label>Response from API:</label>
              <div
                className="response-box response-box-scroll"
                role="region"
                aria-label="Gemini response"
              >
                {geminiLoading
                  ? 'Waiting for response...'
                  : (geminiResponse !== null && geminiResponse !== ''
                      ? geminiResponse
                      : 'Submit a question to see the response.')}
              </div>
            </div>
            <button
              type="button"
              onClick={handleGeminiSaveToMongo}
              disabled={geminiSaveLoading || !(geminiResponse && geminiResponse.trim())}
              className="submit-button gemini-save-button"
            >
              {geminiSaveLoading ? 'Saving...' : 'Gemini submits to MongoDB'}
            </button>
            {geminiSaveMessage && (
              <div className="result-message">
                <p>{geminiSaveMessage}</p>
              </div>
            )}
            {geminiSaveError && (
              <div className="error-message">
                <p>{geminiSaveError}</p>
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}

export default App;
