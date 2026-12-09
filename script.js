// Chess game for two players on one device.
// board[row][col]: row 0 = rank 8 (Black's back rank), row 7 = rank 1 (White's back rank).
// Piece: { type: 'p'|'n'|'b'|'r'|'q'|'k', color: 'w'|'b' }

const PIECE_SYMBOLS = {
  w: { k: "♔", q: "♕", r: "♖", b: "♗", n: "♘", p: "♙" },
  b: { k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" },
};

const KNIGHT_OFFSETS = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
const KING_OFFSETS = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
const ROOK_DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const BISHOP_DIRS = [[1, 1], [1, -1], [-1, 1], [-1, -1]];

const inBounds = (r, c) => r >= 0 && r < 8 && c >= 0 && c < 8;
const opp = (color) => (color === "w" ? "b" : "w");
const squareName = (r, c) => "abcdefgh"[c] + (8 - r);

function cloneBoard(board) {
  return board.map((row) => row.map((p) => (p ? { ...p } : null)));
}

function initialBoard() {
  const b = Array.from({ length: 8 }, () => Array(8).fill(null));
  const back = ["r", "n", "b", "q", "k", "b", "n", "r"];
  for (let c = 0; c < 8; c++) {
    b[0][c] = { type: back[c], color: "b" };
    b[1][c] = { type: "p", color: "b" };
    b[6][c] = { type: "p", color: "w" };
    b[7][c] = { type: back[c], color: "w" };
  }
  return b;
}

function newGame() {
  return {
    board: initialBoard(),
    turn: "w",
    castling: { w: { k: true, q: true }, b: { k: true, q: true } },
    enPassant: null,       // [row, col] square behind a pawn that just double-moved
    lastMove: null,        // { from, to }
    history: [],           // [{ color, text }]
    captured: { w: [], b: [] }, // piece types captured BY each color
    selected: null,
    moves: [],             // legal moves for the selected piece
    status: "playing",     // playing | check | checkmate | stalemate
    winner: null,
    pendingPromotion: null,
  };
}

// ---------- Attack detection ----------

function isSquareAttacked(board, r, c, byColor) {
  // Pawns: a pawn of byColor attacks diagonally forward from its own position.
  const pawnRow = byColor === "w" ? r + 1 : r - 1;
  for (const dc of [-1, 1]) {
    const pc = c + dc;
    if (inBounds(pawnRow, pc)) {
      const p = board[pawnRow][pc];
      if (p && p.color === byColor && p.type === "p") return true;
    }
  }
  // Knights
  for (const [dr, dc] of KNIGHT_OFFSETS) {
    const nr = r + dr, nc = c + dc;
    if (inBounds(nr, nc)) {
      const p = board[nr][nc];
      if (p && p.color === byColor && p.type === "n") return true;
    }
  }
  // King
  for (const [dr, dc] of KING_OFFSETS) {
    const kr = r + dr, kc = c + dc;
    if (inBounds(kr, kc)) {
      const p = board[kr][kc];
      if (p && p.color === byColor && p.type === "k") return true;
    }
  }
  // Sliders
  for (const [dr, dc] of ROOK_DIRS) {
    let nr = r + dr, nc = c + dc;
    while (inBounds(nr, nc)) {
      const p = board[nr][nc];
      if (p) {
        if (p.color === byColor && (p.type === "r" || p.type === "q")) return true;
        break;
      }
      nr += dr; nc += dc;
    }
  }
  for (const [dr, dc] of BISHOP_DIRS) {
    let nr = r + dr, nc = c + dc;
    while (inBounds(nr, nc)) {
      const p = board[nr][nc];
      if (p) {
        if (p.color === byColor && (p.type === "b" || p.type === "q")) return true;
        break;
      }
      nr += dr; nc += dc;
    }
  }
  return false;
}

function findKing(board, color) {
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (p && p.type === "k" && p.color === color) return [r, c];
    }
  }
  return null;
}

function isInCheck(board, color) {
  const k = findKing(board, color);
  return k ? isSquareAttacked(board, k[0], k[1], opp(color)) : false;
}

// ---------- Move generation ----------

// Pseudo-legal moves: follow piece movement rules, castling included, ignoring whether
// the mover's own king is left in check.
function pseudoLegalMoves(game, r, c) {
  const board = game.board;
  const piece = board[r][c];
  if (!piece) return [];
  const moves = [];
  const color = piece.color;
  const add = (tr, tc, extra) => moves.push({ from: [r, c], to: [tr, tc], piece: piece.type, ...extra });

  if (piece.type === "p") {
    const dir = color === "w" ? -1 : 1;
    const startRow = color === "w" ? 6 : 1;
    const promoRow = color === "w" ? 0 : 7;
    const oneR = r + dir;
    if (inBounds(oneR, c) && !board[oneR][c]) {
      add(oneR, c, { promo: oneR === promoRow });
      const twoR = r + 2 * dir;
      if (r === startRow && !board[twoR][c]) add(twoR, c, { double: true });
    }
    for (const dc of [-1, 1]) {
      const tr = r + dir, tc = c + dc;
      if (!inBounds(tr, tc)) continue;
      const target = board[tr][tc];
      if (target && target.color !== color) {
        add(tr, tc, { capture: true, promo: tr === promoRow });
      } else if (!target && game.enPassant && game.enPassant[0] === tr && game.enPassant[1] === tc) {
        add(tr, tc, { capture: true, enPassant: true });
      }
    }
  } else if (piece.type === "n") {
    for (const [dr, dc] of KNIGHT_OFFSETS) {
      const tr = r + dr, tc = c + dc;
      if (!inBounds(tr, tc)) continue;
      const t = board[tr][tc];
      if (!t) add(tr, tc);
      else if (t.color !== color) add(tr, tc, { capture: true });
    }
  } else if (piece.type === "k") {
    for (const [dr, dc] of KING_OFFSETS) {
      const tr = r + dr, tc = c + dc;
      if (!inBounds(tr, tc)) continue;
      const t = board[tr][tc];
      if (!t) add(tr, tc);
      else if (t.color !== color) add(tr, tc, { capture: true });
    }
    // Castling: king on home square, rook on corner, path empty, king not in/through/into check.
    const row = color === "w" ? 7 : 0;
    const enemy = opp(color);
    if (r === row && c === 4 && !isSquareAttacked(board, row, 4, enemy)) {
      const rights = game.castling[color];
      if (rights.k &&
          board[row][5] === null && board[row][6] === null &&
          board[row][7] && board[row][7].type === "r" && board[row][7].color === color &&
          !isSquareAttacked(board, row, 5, enemy) && !isSquareAttacked(board, row, 6, enemy)) {
        add(row, 6, { castle: "k" });
      }
      if (rights.q &&
          board[row][1] === null && board[row][2] === null && board[row][3] === null &&
          board[row][0] && board[row][0].type === "r" && board[row][0].color === color &&
          !isSquareAttacked(board, row, 3, enemy) && !isSquareAttacked(board, row, 2, enemy)) {
        add(row, 2, { castle: "q" });
      }
    }
  } else {
    const dirs = [];
    if (piece.type === "r" || piece.type === "q") dirs.push(...ROOK_DIRS);
    if (piece.type === "b" || piece.type === "q") dirs.push(...BISHOP_DIRS);
    for (const [dr, dc] of dirs) {
      let tr = r + dr, tc = c + dc;
      while (inBounds(tr, tc)) {
        const t = board[tr][tc];
        if (!t) {
          add(tr, tc);
        } else {
          if (t.color !== color) add(tr, tc, { capture: true });
          break;
        }
        tr += dr; tc += dc;
      }
    }
  }
  return moves;
}

// Returns a new board with the move applied (no bookkeeping).
function boardAfter(board, move, promoteTo = "q") {
  const nb = cloneBoard(board);
  const [fr, fc] = move.from;
  const [tr, tc] = move.to;
  const piece = nb[fr][fc];
  nb[fr][fc] = null;
  if (move.enPassant) nb[fr][tc] = null;
  if (move.castle === "k") { nb[fr][5] = nb[fr][7]; nb[fr][7] = null; }
  if (move.castle === "q") { nb[fr][3] = nb[fr][0]; nb[fr][0] = null; }
  nb[tr][tc] = move.promo ? { type: promoteTo, color: piece.color } : piece;
  return nb;
}

// Fully legal moves for the piece at (r,c).
function legalMovesFrom(game, r, c) {
  const piece = game.board[r][c];
  if (!piece) return [];
  return pseudoLegalMoves(game, r, c).filter((m) => !isInCheck(boardAfter(game.board, m), piece.color));
}

function allLegalMoves(game, color) {
  const out = [];
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = game.board[r][c];
      if (p && p.color === color) out.push(...legalMovesFrom(game, r, c));
    }
  }
  return out;
}

// ---------- Making moves ----------

function notationFor(game, move, promoteTo, afterStatus) {
  if (move.castle) {
    return (move.castle === "k" ? "O-O" : "O-O-O") + suffix(afterStatus);
  }
  const piece = game.board[move.from[0]][move.from[1]];
  let text = "";
  if (piece.type !== "p") {
    text += piece.type.toUpperCase();
    // Disambiguate when another piece of the same type can reach the same square.
    const rivals = allLegalMoves(game, piece.color).filter(
      (o) => o.piece === piece.type &&
             !(o.from[0] === move.from[0] && o.from[1] === move.from[1]) &&
             o.to[0] === move.to[0] && o.to[1] === move.to[1]
    );
    if (rivals.length) {
      const sameFile = rivals.some((o) => o.from[1] === move.from[1]);
      const sameRank = rivals.some((o) => o.from[0] === move.from[0]);
      if (!sameFile) text += "abcdefgh"[move.from[1]];
      else if (!sameRank) text += String(8 - move.from[0]);
      else text += squareName(move.from[0], move.from[1]);
    }
  } else if (move.capture) {
    text += "abcdefgh"[move.from[1]];
  }
  if (move.capture) text += "x";
  text += squareName(move.to[0], move.to[1]);
  if (move.promo) text += "=" + promoteTo.toUpperCase();
  return text + suffix(afterStatus);
}

function suffix(status) {
  if (status === "checkmate") return "#";
  if (status === "check") return "+";
  return "";
}

function applyMove(game, move, promoteTo) {
  const [fr, fc] = move.from;
  const [tr, tc] = move.to;
  const mover = game.board[fr][fc];
  const color = mover.color;
  const enemy = opp(color);

  // Compute notation against the pre-move position (needs disambiguation info).
  const preGame = { ...game, board: cloneBoard(game.board) };

  // Captures
  let captured = null;
  if (move.enPassant) captured = game.board[fr][tc];
  else if (game.board[tr][tc]) captured = game.board[tr][tc];
  if (captured) game.captured[color].push(captured.type);

  // Board update
  game.board = boardAfter(game.board, move, promoteTo);

  // Castling rights
  const rights = game.castling;
  if (mover.type === "k") { rights[color].k = false; rights[color].q = false; }
  const homeRow = color === "w" ? 7 : 0;
  if (mover.type === "r" && fr === homeRow) {
    if (fc === 0) rights[color].q = false;
    if (fc === 7) rights[color].k = false;
  }
  if (captured && captured.type === "r") {
    const erow = enemy === "w" ? 7 : 0;
    if (tr === erow && tc === 0) rights[enemy].q = false;
    if (tr === erow && tc === 7) rights[enemy].k = false;
  }

  // En passant target
  game.enPassant = mover.type === "p" && Math.abs(tr - fr) === 2 ? [(fr + tr) / 2, fc] : null;

  game.lastMove = { from: move.from, to: move.to };
  game.turn = enemy;
  game.selected = null;
  game.moves = [];

  // Game status for the side to move
  const inCheck = isInCheck(game.board, enemy);
  const hasMove = allLegalMoves(game, enemy).length > 0;
  if (!hasMove) {
    if (inCheck) { game.status = "checkmate"; game.winner = color; }
    else { game.status = "stalemate"; game.winner = null; }
  } else {
    game.status = inCheck ? "check" : "playing";
  }

  const text = notationFor(preGame, move, promoteTo || "q", game.status);
  game.history.push({ color, text });
}

// ---------- UI ----------

const boardEl = document.getElementById("board");
const statusEl = document.getElementById("status");
const moveListEl = document.getElementById("move-list");
const capWhiteEl = document.getElementById("captured-by-white");
const capBlackEl = document.getElementById("captured-by-black");
const promoEl = document.getElementById("promotion");
const playerWhiteEl = document.getElementById("player-white");
const playerBlackEl = document.getElementById("player-black");
const restartBtn = document.getElementById("restart");

let game = newGame();

function buildBoardSquares() {
  boardEl.innerHTML = "";
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const sq = document.createElement("div");
      sq.className = "square " + ((r + c) % 2 === 0 ? "light" : "dark");
      sq.dataset.r = r;
      sq.dataset.c = c;
      if (c === 0) {
        const rank = document.createElement("span");
        rank.className = "coord rank";
        rank.textContent = 8 - r;
        sq.appendChild(rank);
      }
      if (r === 7) {
        const file = document.createElement("span");
        file.className = "coord file";
        file.textContent = "abcdefgh"[c];
        sq.appendChild(file);
      }
      sq.addEventListener("click", () => onSquareClick(r, c));
      boardEl.appendChild(sq);
    }
  }
}

function render() {
  const squares = boardEl.children;
  const checkedKing = game.status === "check" || game.status === "checkmate"
    ? findKing(game.board, game.turn)
    : null;

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const sq = squares[r * 8 + c];
      sq.querySelectorAll(".piece").forEach((n) => n.remove());
      sq.classList.remove("selected", "last-move", "in-check", "move-dot", "capture-target");

      const last = game.lastMove;
      if (last && ((last.from[0] === r && last.from[1] === c) || (last.to[0] === r && last.to[1] === c))) {
        sq.classList.add("last-move");
      }
      if (game.selected && game.selected[0] === r && game.selected[1] === c) {
        sq.classList.add("selected");
      }
      if (checkedKing && checkedKing[0] === r && checkedKing[1] === c) {
        sq.classList.add("in-check");
      }

      const target = game.moves.find((m) => m.to[0] === r && m.to[1] === c);
      if (target) {
        sq.classList.add(game.board[r][c] || target.enPassant ? "capture-target" : "move-dot");
      }

      const p = game.board[r][c];
      if (p) {
        const span = document.createElement("span");
        span.className = "piece " + (p.color === "w" ? "white" : "black");
        span.textContent = PIECE_SYMBOLS[p.color][p.type];
        sq.appendChild(span);
      }
    }
  }

  // Promotion dialog
  if (game.pendingPromotion) {
    promoEl.classList.remove("hidden");
    const color = game.pendingPromotion.color;
    promoEl.querySelectorAll("button[data-piece]").forEach((btn) => {
      btn.textContent = PIECE_SYMBOLS[color][btn.dataset.piece];
      btn.style.color = color === "w" ? "#fff" : "#111";
      btn.style.textShadow = color === "w" ? "0 0 2px #000, 1px 1px 0 #000" : "none";
    });
  } else {
    promoEl.classList.add("hidden");
  }

  // Status banner
  const sideName = game.turn === "w" ? "White" : "Black";
  const over = game.status === "checkmate" || game.status === "stalemate";
  statusEl.className = "status";
  if (game.status === "checkmate") {
    statusEl.textContent = `Checkmate! ${game.winner === "w" ? "White" : "Black"} wins`;
    statusEl.classList.add("win");
  } else if (game.status === "stalemate") {
    statusEl.textContent = "Stalemate — draw";
    statusEl.classList.add("draw");
  } else if (game.status === "check") {
    statusEl.textContent = `${sideName} to move — Check!`;
    statusEl.classList.add("alert");
  } else {
    statusEl.textContent = `${sideName} to move`;
  }

  playerWhiteEl.classList.toggle("active", !over && game.turn === "w");
  playerBlackEl.classList.toggle("active", !over && game.turn === "b");

  // Move list: pairs of white/black moves
  moveListEl.innerHTML = "";
  for (let i = 0; i < game.history.length; i += 2) {
    const li = document.createElement("li");
    const white = game.history[i] ? game.history[i].text : "";
    const black = game.history[i + 1] ? game.history[i + 1].text : "";
    li.textContent = `${Math.floor(i / 2) + 1}. ${white}${black ? "  " + black : ""}`;
    if (i + 2 >= game.history.length) li.classList.add("latest");
    moveListEl.appendChild(li);
  }
  moveListEl.scrollTop = moveListEl.scrollHeight;

  // Captured pieces
  capWhiteEl.textContent = game.captured.w.map((t) => PIECE_SYMBOLS.b[t]).join(" ");
  capBlackEl.textContent = game.captured.b.map((t) => PIECE_SYMBOLS.w[t]).join(" ");
}

function onSquareClick(r, c) {
  if (game.pendingPromotion) return;
  if (game.status === "checkmate" || game.status === "stalemate") return;

  // Move to a highlighted target
  if (game.selected) {
    const move = game.moves.find((m) => m.to[0] === r && m.to[1] === c);
    if (move) {
      if (move.promo) {
        game.pendingPromotion = { move, color: game.board[move.from[0]][move.from[1]].color };
        render();
        return;
      }
      applyMove(game, move, "q");
      render();
      return;
    }
  }

  // Select own piece, or clear selection
  const p = game.board[r][c];
  if (p && p.color === game.turn) {
    game.selected = [r, c];
    game.moves = legalMovesFrom(game, r, c);
  } else {
    game.selected = null;
    game.moves = [];
  }
  render();
}

promoEl.addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-piece]");
  if (!btn || !game.pendingPromotion) return;
  const { move } = game.pendingPromotion;
  game.pendingPromotion = null;
  applyMove(game, move, btn.dataset.piece);
  render();
});

restartBtn.addEventListener("click", () => {
  if (game.history.length && !confirm("Restart the game?")) return;
  game = newGame();
  render();
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && game.selected && !game.pendingPromotion) {
    game.selected = null;
    game.moves = [];
    render();
  }
});

buildBoardSquares();
render();
