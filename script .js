const game = new Chess();

let gameMode = "online";
let playerColor = "w";
let boardFlipped = false;
let selectedSquare = null;
let legalTargets = [];
let lastMove = null;
let pendingPromotion = null;

let peer = null;
let conn = null;
let isHost = false;

const PIECE_UNICODE = {
  w: { k: "♔", q: "♕", r: "♖", b: "♗", n: "♘", p: "♙" },
  b: { k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" }
};

const FILES = ["a", "b", "c", "d", "e", "f", "g", "h"];
const RANKS = ["8", "7", "6", "5", "4", "3", "2", "1"];

const boardEl = document.getElementById("chessBoard");
const turnIndicatorEl = document.getElementById("turnIndicator");
const playerColorLabelEl = document.getElementById("playerColorLabel");
const gameAlertEl = document.getElementById("gameAlert");
const moveHistoryEl = document.getElementById("moveHistory");
const capturedByWhiteEl = document.getElementById("capturedByWhite");
const capturedByBlackEl = document.getElementById("capturedByBlack");

const promotionModal = document.getElementById("promotionModal");
const promoButtons = document.querySelectorAll(".promo-btn");

const modeButtons = document.querySelectorAll(".mode-btn");
const onlineBox = document.getElementById("onlineBox");
const aiBox = document.getElementById("aiBox");
const localBox = document.getElementById("localBox");

const createRoomBtn = document.getElementById("createRoomBtn");
const myRoomArea = document.getElementById("myRoomArea");
const myRoomCodeEl = document.getElementById("myRoomCode");
const copyRoomBtn = document.getElementById("copyRoomBtn");
const joinRoomInput = document.getElementById("joinRoomInput");
const joinRoomBtn = document.getElementById("joinRoomBtn");
const connectionStatusEl = document.getElementById("connectionStatus");

const newGameBtn = document.getElementById("newGameBtn");
const flipBoardBtn = document.getElementById("flipBoardBtn");

function setConnectionStatus(text, type = "") {
  connectionStatusEl.textContent = text;
  connectionStatusEl.className = "status-pill" + (type ? ` ${type}` : "");
}

function generateShortRoomId() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "CHESS-";
  for (let i = 0; i < 4; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return code;
}

function initPeer(customId = null) {
  if (peer) {
    peer.destroy();
    peer = null;
  }
  peer = customId ? new Peer(customId) : new Peer();

  peer.on("error", (err) => {
    setConnectionStatus("تعذر الاتصال بالشبكة: " + err.type, "error");
  });

  return peer;
}

function setupConnectionHandlers(connection) {
  conn = connection;

  conn.on("open", () => {
    setConnectionStatus("متصل بصديقك! المباراة بدأت 🎮", "connected");
    if (isHost) {
      playerColor = "w";
      boardFlipped = false;
      resetGameLocal();
      conn.send({ type: "start", colorForGuest: "b" });
    }
    updateUI();
  });

  conn.on("data", (data) => {
    if (!data || !data.type) return;

    if (data.type === "start") {
      playerColor = data.colorForGuest || "b";
      boardFlipped = playerColor === "b";
      resetGameLocal();
      setConnectionStatus("انضممت للغرفة بنجاح! أنت تلعب بالأسود ♚", "connected");
      updateUI();
    } else if (data.type === "move") {
      const moveResult = game.move({
        from: data.from,
        to: data.to,
        promotion: data.promotion || "q"
      });
      if (moveResult) {
        lastMove = { from: moveResult.from, to: moveResult.to };
        clearSelection();
        updateUI();
      }
    } else if (data.type === "reset") {
      resetGameLocal();
      updateUI();
    }
  });

  conn.on("close", () => {
    setConnectionStatus("انقطع الاتصال بصديقك", "error");
    conn = null;
  });
}

createRoomBtn.addEventListener("click", () => {
  isHost = true;
  const roomId = generateShortRoomId();
  setConnectionStatus("جاري إنشاء الغرفة...");
  const p = initPeer(roomId);

  p.on("open", (id) => {
    myRoomCodeEl.textContent = id;
    myRoomArea.classList.remove("hidden");
    setConnectionStatus("الغرفة جاهزة! أرسل الكود لصديقك وانتظر دخوله");
  });

  p.on("connection", (incomingConn) => {
    setupConnectionHandlers(incomingConn);
  });
});

copyRoomBtn.addEventListener("click", async () => {
  const code = myRoomCodeEl.textContent;
  try {
    await navigator.clipboard.writeText(code);
    copyRoomBtn.textContent = "تم النسخ ✓";
    setTimeout(() => (copyRoomBtn.textContent = "نسخ الكود 📋"), 1800);
  } catch (_) {
    alert("كود الغرفة: " + code);
  }
});

joinRoomBtn.addEventListener("click", () => {
  const targetId = joinRoomInput.value.trim().toUpperCase();
  if (!targetId) {
    setConnectionStatus("اكتب كود الغرفة أولاً", "error");
    return;
  }
  isHost = false;
  setConnectionStatus("جاري الاتصال بغرفة صديقك...");
  const p = initPeer();

  p.on("open", () => {
    const outgoingConn = p.connect(targetId, { reliable: true });
    setupConnectionHandlers(outgoingConn);
  });
});

modeButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    modeButtons.forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    gameMode = btn.dataset.mode;

    onlineBox.classList.toggle("hidden", gameMode !== "online");
    aiBox.classList.toggle("hidden", gameMode !== "ai");
    localBox.classList.toggle("hidden", gameMode !== "local");

    if (gameMode === "ai" || gameMode === "local") {
      playerColor = "w";
      boardFlipped = false;
    }
    resetGameLocal();
    updateUI();
  });
});

function resetGameLocal() {
  game.reset();
  lastMove = null;
  pendingPromotion = null;
  promotionModal.classList.add("hidden");
  clearSelection();
}

newGameBtn.addEventListener("click", () => {
  resetGameLocal();
  updateUI();
  if (gameMode === "online" && conn && conn.open) {
    conn.send({ type: "reset" });
  }
});

flipBoardBtn.addEventListener("click", () => {
  boardFlipped = !boardFlipped;
  renderBoard();
});

function clearSelection() {
  selectedSquare = null;
  legalTargets = [];
}

function canPlayerControlCurrentTurn() {
  if (game.game_over()) return false;
  if (gameMode === "local") return true;
  if (gameMode === "ai") return game.turn() === "w";
  if (gameMode === "online") {
    if (!conn || !conn.open) return false;
    return game.turn() === playerColor;
  }
  return false;
}

function handleSquareClick(sqName) {
  if (!canPlayerControlCurrentTurn()) return;

  const targetMove = legalTargets.find((m) => m.to === sqName);
  if (selectedSquare && targetMove) {
    const isPromotion = targetMove.flags.includes("p") || Boolean(targetMove.promotion);
    if (isPromotion) {
      pendingPromotion = { from: selectedSquare, to: sqName };
      openPromotionModal(game.turn());
      return;
    }
    executeMove(selectedSquare, sqName, "q");
    return;
  }

  const piece = game.get(sqName);
  if (piece && piece.color === game.turn()) {
    selectedSquare = sqName;
    legalTargets = game.moves({ square: sqName, verbose: true });
  } else {
    clearSelection();
  }
  renderBoard();
}

function openPromotionModal(turnColor) {
  document.getElementById("promoQ").textContent = PIECE_UNICODE[turnColor].q;
  document.getElementById("promoR").textContent = PIECE_UNICODE[turnColor].r;
  document.getElementById("promoB").textContent = PIECE_UNICODE[turnColor].b;
  document.getElementById("promoN").textContent = PIECE_UNICODE[turnColor].n;
  promotionModal.classList.remove("hidden");
}

promoButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    if (!pendingPromotion) return;
    const chosenPiece = btn.dataset.piece;
    const { from, to } = pendingPromotion;
    pendingPromotion = null;
    promotionModal.classList.add("hidden");
    executeMove(from, to, chosenPiece);
  });
});

function executeMove(from, to, promotion = "q") {
  const move = game.move({ from, to, promotion });
  if (!move) return;

  lastMove = { from: move.from, to: move.to };
  clearSelection();
  updateUI();

  if (gameMode === "online" && conn && conn.open) {
    conn.send({
      type: "move",
      from: move.from,
      to: move.to,
      promotion: move.promotion || promotion
    });
  } else if (gameMode === "ai" && !game.game_over() && game.turn() === "b") {
    setTimeout(makeAiMove, 420);
  }
}

function makeAiMove() {
  const moves = game.moves({ verbose: true });
  if (moves.length === 0) return;

  const pieceValues = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
  let bestMoves = [];
  let bestScore = -999;

  for (const m of moves) {
    let score = Math.random() * 0.4;
    if (m.captured) {
      score += (pieceValues[m.captured] || 1) * 10;
    }
    if (m.promotion) {
      score += 8;
    }
    if (m.san.includes("+")) {
      score += 3;
    }
    if (score > bestScore) {
      bestScore = score;
      bestMoves = [m];
    } else if (Math.abs(score - bestScore) < 0.01) {
      bestMoves.push(m);
    }
  }

  const chosen = bestMoves[Math.floor(Math.random() * bestMoves.length)];
  const result = game.move(chosen);
  if (result) {
    lastMove = { from: result.from, to: result.to };
    updateUI();
  }
}

function findKingSquare(color) {
  const board = game.board();
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const cell = board[r][c];
      if (cell && cell.type === "k" && cell.color === color) {
        return cell.square;
      }
    }
  }
  return null;
}

function renderBoard() {
  boardEl.innerHTML = "";
  const ranksOrder = boardFlipped ? [...RANKS].reverse() : RANKS;
  const filesOrder = boardFlipped ? [...FILES].reverse() : FILES;

  const inCheckKingSq = game.in_check() ? findKingSquare(game.turn()) : null;

  ranksOrder.forEach((rank, rIdx) => {
    filesOrder.forEach((file, fIdx) => {
      const sqName = file + rank;
      const fileIndex = FILES.indexOf(file);
      const rankIndex = RANKS.indexOf(rank);
      const isLight = (fileIndex + rankIndex) % 2 === 0;

      const sqDiv = document.createElement("div");
      sqDiv.className = "square " + (isLight ? "light" : "dark");
      sqDiv.dataset.square = sqName;

      if (selectedSquare === sqName) {
        sqDiv.classList.add("selected");
      }

      if (lastMove && (lastMove.from === sqName || lastMove.to === sqName)) {
        sqDiv.classList.add("last-move");
      }

      if (inCheckKingSq === sqName) {
        sqDiv.classList.add("in-check");
      }

      const legalMatch = legalTargets.find((m) => m.to === sqName);
      if (legalMatch) {
        if (legalMatch.captured || legalMatch.flags.includes("e")) {
          sqDiv.classList.add("legal-capture");
        } else {
          sqDiv.classList.add("legal-move");
        }
      }

      if (fIdx === 0) {
        const rSpan = document.createElement("span");
        rSpan.className = "coord-rank";
        rSpan.textContent = rank;
        sqDiv.appendChild(rSpan);
      }

      if (rIdx === 7) {
        const fSpan = document.createElement("span");
        fSpan.className = "coord-file";
        fSpan.textContent = file;
        sqDiv.appendChild(fSpan);
      }

      const piece = game.get(sqName);
      if (piece) {
        const pSpan = document.createElement("span");
        pSpan.className = "piece " + (piece.color === "w" ? "white" : "black");
        pSpan.textContent = PIECE_UNICODE[piece.color][piece.type];
        sqDiv.appendChild(pSpan);
      }

      sqDiv.addEventListener("click", () => handleSquareClick(sqName));
      boardEl.appendChild(sqDiv);
    });
  });
}

function updateCapturedAndHistory() {
  const history = game.history({ verbose: true });
  const byWhite = [];
  const byBlack = [];

  history.forEach((m) => {
    if (m.captured) {
      if (m.color === "w") {
        byWhite.push(PIECE_UNICODE.b[m.captured]);
      } else {
        byBlack.push(PIECE_UNICODE.w[m.captured]);
      }
    }
  });

  capturedByWhiteEl.textContent = byWhite.length ? byWhite.join(" ") : "—";
  capturedByBlackEl.textContent = byBlack.length ? byBlack.join(" ") : "—";

  moveHistoryEl.innerHTML = "";
  for (let i = 0; i < history.length; i += 2) {
    const li = document.createElement("li");
    const num = Math.floor(i / 2) + 1;
    const whiteMove = history[i] ? history[i].san : "";
    const blackMove = history[i + 1] ? history[i + 1].san : "";
    li.textContent = `${num}. ${whiteMove}   ${blackMove}`;
    moveHistoryEl.appendChild(li);
  }
  moveHistoryEl.scrollTop = moveHistoryEl.scrollHeight;
}

function updateStatusAlerts() {
  const turnText = game.turn() === "w" ? "الأبيض ♔" : "الأسود ♚";
  turnIndicatorEl.textContent = turnText;

  if (gameMode === "local") {
    playerColorLabelEl.textContent = "كلا اللونين (محلي)";
  } else {
    playerColorLabelEl.textContent = playerColor === "w" ? "الأبيض ♔" : "الأسود ♚";
  }

  gameAlertEl.classList.remove("hidden");
  if (game.in_checkmate()) {
    const winner = game.turn() === "w" ? "الأسود ♚" : "الأبيض ♔";
    gameAlertEl.textContent = `كش مات! الفائز هو ${winner} 🏆`;
  } else if (game.in_draw() || game.in_stalemate() || game.in_threefold_repetition()) {
    gameAlertEl.textContent = "انتهت المباراة بالتعادل 🤝";
  } else if (game.in_check()) {
    gameAlertEl.textContent = `تحذير: الملك ${turnText} في حالة كش! ⚠️`;
  } else {
    gameAlertEl.classList.add("hidden");
  }
}

function updateUI() {
  renderBoard();
  updateCapturedAndHistory();
  updateStatusAlerts();
}

updateUI();
