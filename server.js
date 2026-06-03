require("dotenv").config();
const express = require("express");
const cors = require("cors");
const axios = require("axios");
const { v4: uuidv4 } = require("uuid");

const app = express();

app.use(cors());
app.use(express.json());

// 🧠 memória simples
const sessions = {};

// 🛠️ tools
const tools = {
  getTime: () => {
    return new Date().toLocaleString();
  },

  calculate: (expression) => {
    // AVISO: Em um ambiente de produção real, NUNCA use eval(). 
    // Use bibliotecas seguras como 'mathjs'.
    try {
      // Pequena trava de segurança básica para permitir apenas números e operadores
      if (!/^[0-9+\-*/().\s]+$/.test(expression)) {
        return "Erro: Expressão matemática inválida.";
      }
      return eval(expression).toString();
    } catch {
      return "Erro ao calcular";
    }
  }
};

// 🎯 prompt do agente
const SYSTEM_PROMPT = `
Você é um Agente de IA prestativo e direto.

Você tem acesso a ferramentas e deve usá-las quando o usuário pedir algo relacionado a tempo ou matemática.

TOOLS DISPONÍVEIS:
- getTime (não precisa de argumento)
- calculate (passe a expressão matemática, ex: 2 + 2)

Para usar uma ferramenta, você DEVE incluir em sua resposta EXATAMENTE o formato abaixo:
TOOL: nome_da_ferramenta | argumento
`;

console.log("GROQ KEY:", process.env.GROQ_API_KEY ? "OK" : "MISSING");

app.post("/chat", async (req, res) => {
  const { message, sessionId } = req.body;

  // Trava para evitar que a API trave se a mensagem vier vazia
  if (!message) {
    return res.status(400).json({ reply: "Erro: A mensagem não pode estar vazia." });
  }

  const id = sessionId || uuidv4();

  // Inicializa a sessão se não existir
  if (!sessions[id]) {
    sessions[id] = [{ role: "system", content: SYSTEM_PROMPT }];
  }

  sessions[id].push({ role: "user", content: message });

  // 🔥 Garante que o System Prompt (index 0) NUNCA seja apagado do histórico
  const messagesToSend = [
    sessions[id][0], 
    ...sessions[id].slice(1).slice(-9) // Pega apenas as últimas 9 mensagens da conversa
  ];

  try {
    const response = await axios.post(
      "https://api.groq.com/openai/v1/chat/completions",
      {
        model: "llama3-8b-8192",
        messages: messagesToSend 
      },
      {
        headers: {
          Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
          "Content-Type": "application/json"
        }
      }
    );

    let reply = response.data.choices?.[0]?.message?.content;

    if (!reply) {
      return res.json({ reply: "Sem resposta da IA", sessionId: id });
    }

    console.log("RESPOSTA GROQ:", reply);

    // 🛠️ tool system - Usa .includes para achar o comando mesmo no meio do texto
    if (reply.includes("TOOL:")) {
      try {
        // Extrai apenas a parte da string a partir de "TOOL:"
        const toolCommand = reply.substring(reply.indexOf("TOOL:"));
        const cleanCommand = toolCommand.replace("TOOL:", "").trim();
        const [toolName, arg] = cleanCommand.split("|").map(s => s.trim());

        if (tools[toolName]) {
          const result = tools[toolName](arg || "");

          // Salva o resultado no histórico para a IA saber o que aconteceu
          sessions[id].push({
            role: "assistant",
            content: `Executei a tool ${toolName}. O resultado foi: ${result}`
          });

          // Retorna o resultado para o usuário
          reply = `🛠️ Resultado da ferramenta: ${result}`;
        } else {
          reply = `Ferramenta '${toolName}' não encontrada.`;
        }
      } catch (err) {
        reply = "Erro interno ao processar a ferramenta.";
      }
    } else {
      // Se não for ferramenta, salva a resposta normal no histórico
      sessions[id].push({ role: "assistant", content: reply });
    }

    res.json({ reply, sessionId: id });

  } catch (err) {
    console.error("ERRO GROQ:", err.response?.data || err.message);
    res.json({ reply: "Erro ao conectar com a IA (Groq).", sessionId: id });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`🤖 Agente rodando em http://localhost:${PORT}`);
});