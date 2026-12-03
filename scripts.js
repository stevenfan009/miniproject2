// =====================================================================
//  Helper functions
// =====================================================================

function cell(index) {
    return document.getElementById('c' + (index + 1));
}

function setCell(index, mark) {
    cell(index).textContent = mark;
}

function setLabel(id, text) {
    document.getElementById(id).textContent = text;
}

function addChatLine(text) {
    const chatLog = document.getElementById('chat-log');
    chatLog.value += text + '\n';
    chatLog.scrollTop = chatLog.scrollHeight;
}

// Adds a function to each cell that calls everything in cell click
// handlers.  The handlers will need the index rather than the button,
// so it's passed explicitly rather than using event.target .
const cellClickHandlers = [];
for (let i = 0; i < 9; i++) {
    cell(i).onclick = () => {
        for (const handler of [...cellClickHandlers]) {
            handler(i);
        }
    };
}

// Adds a function to the list of handlers and returns
// a function to call to remove the handler.
function onCellClick(handler) {
    cellClickHandlers.push(handler);
    return () => {
        const pos = cellClickHandlers.indexOf(handler);
        if (pos !== -1) cellClickHandlers.splice(pos, 1);
    };
}

// =====================================================================
//  Connection between tabs (Already works)
//  BroadcastChannel sends a message to every other tab that opened a
//  channel with the same name. It never sends back to yourself.
// =====================================================================
class Connection {
    constructor(room) {
        this.id = Math.random().toString(36).slice(2, 6);   // short random id for this tab
        this.channel = new BroadcastChannel('tictactoe-' + room);
        this.handlers = [];

        // Runs every time ANOTHER tab sends something on this channel.
        this.channel.onmessage = (event) => {
            const msg = event.data;
            console.log('received', msg);
            for (const handler of [...this.handlers]) {
                handler(msg);
            }
        };
    }

    // Send a message object to the other tab(s). Adds "from" = this tab's id.
    // Example: conn.send({ type: 'move', index: 4, n: 0 });
    // postMessage is an asynchronous method of BroadcastChannel
    send(msg) {
        const fullMsg = { ...msg, from: this.id };
        console.log('sent', fullMsg);
        this.channel.postMessage(fullMsg);
    }

    // Call handler(msg) for every incoming message.
    // Returns a function that can be called to stop listening
    // Example:
    //   const stop = conn.onMessage(msg => console.log(msg));
    //   stop();
    onMessage(handler) {
        this.handlers.push(handler);
        // When the returned function is called the handler is removed
        // Note: the handler is remembered through the closure
        return () => {
            this.handlers = this.handlers.filter(h => h !== handler);
        };
    }
}

// =====================================================================
//  Connect button + chat (this already works)
// =====================================================================
let conn = null;

document.getElementById('connect-btn').onclick = () => {
    const room = document.getElementById('room-txt').value || 'room-1';
    conn = new Connection(room);
    setLabel('tab-lbl', 'Connected as tab ' + conn.id);

    document.getElementById('connect-btn').disabled = true;
    document.getElementById('room-txt').disabled = true;
    document.getElementById('host-btn').disabled = false;
    document.getElementById('join-btn').disabled = false;
    document.getElementById('chat-txt').disabled = false;
    document.getElementById('chat-btn').disabled = false;

    // Show chat messages from the other tab
    // Note: This is a regular function, not asynchronous.
    // The asynchronous part comes from the fact that postMessage
    // sends messages asynchronously that are queued to be
    // handled one at a time by the channel's onmessage
    // function.
    conn.onMessage((msg) => {
        if (msg.type === 'chat') {
            addChatLine(msg.from + ': ' + msg.text);
        }
    });
};

document.getElementById('chat-btn').onclick = () => {
    const input = document.getElementById('chat-txt');
    if (input.value === '') return;
    conn.send({ type: 'chat', text: input.value });   // Send to the other tab
    addChatLine('me: ' + input.value);
    input.value = '';
};

document.getElementById('host-btn').onclick = () => {
    document.getElementById('host-btn').disabled = true;
    document.getElementById('join-btn').disabled = true;
    startAsHost();
};

document.getElementById('join-btn').onclick = () => {
    document.getElementById('host-btn').disabled = true;
    document.getElementById('join-btn').disabled = true;
    startAsGuest();
};


// 60 seconds per move.
const TURN_TIME_MS = 60 * 1000;
let opponentId = null;

function checkWinner(board) {
    // All 8 ways to win.
    const winningLines = [
        [0, 1, 2],
        [3, 4, 5],
        [6, 7, 8],
        [0, 3, 6],
        [1, 4, 7],
        [2, 5, 8],
        [0, 4, 8],
        [2, 4, 6]
    ];

    // Check if a player has three marks in a line.
    for (let i = 0; i < winningLines.length; i++) {
        const first = winningLines[i][0];
        const second = winningLines[i][1];
        const third = winningLines[i][2];

        if (board[first] !== null &&
            board[first] === board[second] &&
            board[first] === board[third]) {
            return board[first];
        }
    }

    // An empty cell means the game is not over.
    for (let i = 0; i < board.length; i++) {
        if (board[i] === null) {
            return null;
        }
    }

    // The board is full and nobody won.
    return 'draw';
}

function waitForClick(board, timeoutMs) {
    return new Promise((resolve) => {
        const stop = onCellClick((index) => {
            // Keep waiting if this cell is already taken.
            if (board[index] !== null) {
                return;
            }

            stop();
            resolve(index);
        });

        // Stop waiting when the time runs out.
        if (timeoutMs !== undefined) {
            setTimeout(() => {
                stop();
                resolve(null);
            }, timeoutMs);
        }
    });
}

function waitForMessage(types, timeoutMs) {
    return new Promise((resolve) => {
        const stop = conn.onMessage((msg) => {
            // Ignore messages we are not waiting for.
            if (!types.includes(msg.type)) {
                return;
            }

            stop();
            resolve(msg);
        });

        if (timeoutMs !== undefined) {
            setTimeout(() => {
                stop();
                resolve(null);
            }, timeoutMs);
        }
    });
}

async function startAsHost() {
    setLabel('game-over-lbl', 'Waiting for someone to join...');

    // Wait for a guest and send a reply.
    const msg = await waitForMessage(['hello']);
    opponentId = msg.from;
    conn.send({ type: 'welcome', to: opponentId });

    await playGame('X');
}

async function startAsGuest() {
    setLabel('game-over-lbl', 'Looking for a host...');

    // Try again every second until a host replies to this tab.
    while (true) {
        conn.send({ type: 'hello' });
        const msg = await waitForMessage(['welcome'], 1000);

        if (msg !== null && msg.to === conn.id) {
            opponentId = msg.from;
            break;
        }
    }

    await playGame('O');
}

async function playGame(myMark) {
    const board = [null, null, null, null, null, null, null, null, null];
    let turn = 'X';
    let moveNumber = 0;

    setLabel('me-lbl', myMark);
    setLabel('game-over-lbl', '');

    // Start with an empty board.
    for (let i = 0; i < board.length; i++) {
        setCell(i, '');
    }

    while (checkWinner(board) === null) {
        setLabel('next-lbl', turn);
        const stopCountdown = startCountdown(TURN_TIME_MS);

        if (turn === myMark) {
            // Wait for this player to choose an empty cell.
            const index = await waitForClick(board, TURN_TIME_MS);
            stopCountdown();

            if (index === null) {
                conn.send({ type: 'forfeit' });
                setLabel('game-over-lbl', 'You ran out of time. You lose.');
                return;
            }

            board[index] = turn;
            setCell(index, turn);
            conn.send({ type: 'move', index, n: moveNumber });
        } else {
            // Give the other player's message one extra second to arrive.
            const msg = await waitForMessage(
                ['move', 'forfeit'], TURN_TIME_MS + 1000
            );
            stopCountdown();

            if (msg === null || msg.type === 'forfeit') {
                setLabel('game-over-lbl', 'No move from your opponent in time. You win!');
                return;
            }

            board[msg.index] = turn;
            setCell(msg.index, turn);
        }

        moveNumber++;

        if (turn === 'X') {
            turn = 'O';
        } else {
            turn = 'X';
        }
    }

    // Show the result on this tab.
    const winner = checkWinner(board);

    if (winner === 'draw') {
        setLabel('game-over-lbl', "It's a draw!");
    } else if (winner === myMark) {
        setLabel('game-over-lbl', 'You win!');
    } else {
        setLabel('game-over-lbl', 'You lose.');
    }
}

function startCountdown(ms) {
    const endTime = Date.now() + ms;

    const show = () => {
        const secondsLeft = Math.max(0, Math.ceil((endTime - Date.now()) / 1000));
        setLabel('timer-lbl', secondsLeft);
    };

    show();
    const interval = setInterval(show, 250);

    return () => {
        clearInterval(interval);
        setLabel('timer-lbl', '');
    };
}