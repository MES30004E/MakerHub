import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';

const speaker = readFileSync(new URL('./speakers.png',import.meta.url)).toString('base64');
createServer(async (req,res) => {
  res.setHeader('Content-Type','application/json');
  if (req.url === '/api/version') return res.end('{"version":"synthetic-test"}');
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (req.url !== '/api/chat' || input.model !== 'qwen3.5:9b' || input.messages?.[1]?.images?.length !== 1 ||
      input.messages[1].images[0] !== speaker) {
    res.statusCode = 400;
    return res.end('{"error":"Unexpected image or request."}');
  }
  const content = JSON.stringify({
    originalText:'商品名称: 迷你喇叭\n已选: 4Ω 2W\n每包数量: 2 个\n购买数量: 1 包\n实付: S$2.15',
    productName:'Mini speaker',selectedVariant:'4Ω 2W',specifications:'',translation:'Mini speaker',
    packSize:'2 个',packs:'1 包',checkout:'S$2.15',packPrice:'',shipping:'',discount:'',
  });
  res.end(JSON.stringify({ done:true,message:{ content } }));
}).listen(4197,'127.0.0.1');
