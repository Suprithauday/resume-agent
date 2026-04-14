const https = require('https');

module.exports = async function (context, req) {

  // CORS headers
  const headers = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Content-Type': 'application/json'
  };

  // Handle preflight
  if (req.method === 'OPTIONS') {
    context.res = { status: 200, headers, body: '' };
    return;
  }

  if (req.method !== 'POST') {
    context.res = { status: 405, headers, body: JSON.stringify({ error: 'Method not allowed' }) };
    return;
  }

  const { resumeText } = req.body || {};
  if (!resumeText) {
    context.res = { status: 400, headers, body: JSON.stringify({ error: 'resumeText is required' }) };
    return;
  }

  // ── KEY LIVES HERE IN AZURE ENVIRONMENT VARIABLES ONLY ──
  // Never hardcoded — set in Azure Portal → Static Web App → Configuration
  const endpoint = process.env.AZURE_OPENAI_ENDPOINT;
  const apiKey   = process.env.AZURE_OPENAI_KEY;
  const model    = process.env.AZURE_OPENAI_MODEL || 'gpt-4o';
  const apiVer   = '2024-02-15-preview';

  if (!endpoint || !apiKey) {
    context.res = { status: 500, headers, body: JSON.stringify({ error: 'API not configured. Please set environment variables in Azure Portal.' }) };
    return;
  }

  const systemPrompt = `You are a resume parser. Extract all information from the resume and return ONLY valid JSON. No markdown, no explanation, just raw JSON.

Schema:
{
  "name": "",
  "email": "",
  "phone": "",
  "location": "",
  "linkedin": "",
  "summary": "",
  "skills": [],
  "experience": [{"title":"","company":"","duration":"","bullets":[]}],
  "education": [{"degree":"","institution":"","year":""}],
  "certifications": [],
  "languages": []
}`;

  const payload = JSON.stringify({
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: `Extract resume info:\n\n${resumeText.substring(0, 6000)}` }
    ],
    temperature: 0.1,
    max_tokens: 2000
  });

  try {
    const endpointUrl = new URL(`${endpoint}/openai/deployments/${model}/chat/completions?api-version=${apiVer}`);

    const result = await new Promise((resolve, reject) => {
      const options = {
        hostname: endpointUrl.hostname,
        path: endpointUrl.pathname + endpointUrl.search,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'api-key': apiKey,
          'Content-Length': Buffer.byteLength(payload)
        }
      };
      const req2 = https.request(options, res => {
        let data = '';
        res.on('data', c => data += c);
        res.on('end', () => resolve({ status: res.statusCode, body: data }));
      });
      req2.on('error', reject);
      req2.write(payload);
      req2.end();
    });

    if (result.status !== 200) {
      context.res = { status: result.status, headers, body: result.body };
      return;
    }

    const aoai = JSON.parse(result.body);
    let raw = aoai.choices[0].message.content.trim();
    raw = raw.replace(/```json\n?/g,'').replace(/```\n?/g,'').trim();
    const parsed = JSON.parse(raw);

    context.res = { status: 200, headers, body: JSON.stringify(parsed) };

  } catch(e) {
    context.res = { status: 500, headers, body: JSON.stringify({ error: e.message }) };
  }
};
