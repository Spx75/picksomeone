// Connect to Socket.io server
const socket = io();

// Local Client State
let myPlayerId = null;
let myRoomCode = null;
let isHost = false;
let currentRoomState = null; // LOBBY, QUESTIONS, VOTING, RESULTS, GAME_OVER
let myVotedCandidateId = null; // Track who I voted for in the current round

// DOM Elements
const screens = {
  home: document.getElementById('screen-home'),
  lobby: document.getElementById('screen-lobby'),
  questions: document.getElementById('screen-questions'),
  voting: document.getElementById('screen-voting'),
  results: document.getElementById('screen-results'),
  gameover: document.getElementById('screen-gameover')
};

// General Elements
const roomBadge = document.getElementById('room-badge');
const badgeCode = document.getElementById('badge-code');
const toast = document.getElementById('toast');
const toastMessage = document.getElementById('toast-message');

// Home Screen Elements
const inputPlayerName = document.getElementById('input-player-name');
const inputRoomCode = document.getElementById('input-room-code');
const btnCreateRoom = document.getElementById('btn-create-room');
const btnJoinRoom = document.getElementById('btn-join-room');

// Lobby Screen Elements
const lobbyCodeDisplay = document.getElementById('lobby-code-display');
const btnCopyLink = document.getElementById('btn-copy-link');
const copyText = document.getElementById('copy-text');
const lobbyCount = document.getElementById('lobby-count');
const lobbyPlayersList = document.getElementById('lobby-players-list');
const btnStartGame = document.getElementById('btn-start-game');
const hostStartMsg = document.getElementById('host-start-msg');
const lobbySettings = document.getElementById('lobby-settings');
const timerRange = document.getElementById('timer-range');
const timerVal = document.getElementById('timer-val');

// Questions Screen Elements
const timerSecondsText = document.getElementById('timer-seconds-text');
const timerProgressFill = document.getElementById('timer-progress-fill');

// Host Skip Elements
const hostSkipContainer = document.getElementById('host-skip-container');
const safetyWrapper = document.getElementById('safety-wrapper');
const safetyCover = document.getElementById('safety-cover');
const btnSkipStage = document.getElementById('btn-skip-stage');

// Questions Screen Elements
const inputQuestion = document.getElementById('input-question');
const btnSubmitQuestion = document.getElementById('btn-submit-question');
const questionsPlayersStatus = document.getElementById('questions-players-status');

// Voting Screen Elements
const currentQNum = document.getElementById('current-q-num');
const totalQNum = document.getElementById('total-q-num');
const votingQuestionText = document.getElementById('voting-question-text');
const votingCandidates = document.getElementById('voting-candidates');
const votingPlayersStatus = document.getElementById('voting-players-status');

// Results Screen Elements
const resultsQuestionText = document.getElementById('results-question-text');
const resultsList = document.getElementById('results-list');
const btnNextQuestion = document.getElementById('btn-next-question');
const hostNextMsg = document.getElementById('host-next-msg');

// Game Over Screen Elements
const finalLeaderboardList = document.getElementById('final-leaderboard-list');
const btnRestartGame = document.getElementById('btn-restart-game');

// ==========================================
// UTILITY FUNCTIONS
// ==========================================

// Switch active screen smoothly
function showScreen(screenKey) {
  Object.keys(screens).forEach(key => {
    if (key === screenKey) {
      screens[key].classList.add('active');
    } else {
      screens[key].classList.remove('active');
    }
  });
}

// Show Toast error/notification
let toastTimeout = null;
function showToast(message, isSuccess = false) {
  toastMessage.textContent = message;
  toast.classList.remove('hidden');
  
  if (isSuccess) {
    toast.style.background = 'rgba(16, 185, 129, 0.9)';
    toast.style.borderColor = 'rgba(16, 185, 129, 0.3)';
    toast.style.boxShadow = '0 10px 25px rgba(16, 185, 129, 0.3)';
  } else {
    toast.style.background = 'rgba(239, 68, 68, 0.9)';
    toast.style.borderColor = 'rgba(239, 68, 68, 0.3)';
    toast.style.boxShadow = '0 10px 25px rgba(239, 68, 68, 0.3)';
  }

  if (toastTimeout) clearTimeout(toastTimeout);
  
  toastTimeout = setTimeout(() => {
    toast.classList.add('hidden');
  }, 3500);
}

// Copy Room Code/Link fallback
function copyRoomCode(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => {
      onCopySuccess();
    }).catch(err => {
      fallbackCopy(text);
    });
  } else {
    fallbackCopy(text);
  }
}

function fallbackCopy(text) {
  const textArea = document.createElement("textarea");
  textArea.value = text;
  textArea.style.position = "fixed";  // Avoid scrolling to bottom
  document.body.appendChild(textArea);
  textArea.focus();
  textArea.select();
  try {
    document.execCommand('copy');
    onCopySuccess();
  } catch (err) {
    showToast('فشل نسخ الكود تلقائياً، يرجى نسخه يدوياً.');
  }
  document.body.removeChild(textArea);
}

function onCopySuccess() {
  copyText.textContent = 'تم النسخ! ✅';
  showToast('تم نسخ كود الغرفة إلى الحافظة!', true);
  setTimeout(() => {
    copyText.textContent = 'نسخ الكود 📋';
  }, 2000);
}

// ==========================================
// DOM EVENT LISTENERS
// ==========================================

// Create Room
btnCreateRoom.addEventListener('click', () => {
  const name = inputPlayerName.value;
  socket.emit('createRoom', { playerName: name });
});

// Join Room
btnJoinRoom.addEventListener('click', () => {
  const name = inputPlayerName.value;
  const code = inputRoomCode.value;
  socket.emit('joinRoom', { roomCode: code, playerName: name });
});

// Start Game (Host only)
btnStartGame.addEventListener('click', () => {
  const duration = timerRange ? parseInt(timerRange.value) : 60;
  socket.emit('startGame', { questionDuration: duration });
});

// Submit Question
btnSubmitQuestion.addEventListener('click', () => {
  const qText = inputQuestion.value;
  if (!qText || qText.trim() === '') {
    return showToast('الرجاء كتابة تكملة للسؤال أولاً.');
  }
  socket.emit('submitQuestion', { questionText: qText });
  // Disable input & button while waiting
  inputQuestion.disabled = true;
  btnSubmitQuestion.disabled = true;
  btnSubmitQuestion.innerHTML = '⏳ تم الإرسال، بانتظار البقية...';
});

// Next Question (Host only)
btnNextQuestion.addEventListener('click', () => {
  socket.emit('nextQuestion');
});

// Restart Game (Host only)
btnRestartGame.addEventListener('click', () => {
  socket.emit('restartGame');
});

// Copy Code Button
btnCopyLink.addEventListener('click', () => {
  if (myRoomCode) {
    copyRoomCode(myRoomCode);
  }
});

// Prevent typing space first and enforce uppercase on room code input
inputRoomCode.addEventListener('input', (e) => {
  e.target.value = e.target.value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
});

// Slider value updates format representation
if (timerRange && timerVal) {
  timerRange.addEventListener('input', (e) => {
    const val = parseInt(e.target.value);
    if (val === 90) {
      timerVal.textContent = 'دقيقة ونصف (90 ثانية)';
    } else if (val >= 60) {
      const minutes = Math.floor(val / 60);
      const seconds = val % 60;
      timerVal.textContent = `${minutes}:${seconds.toString().padStart(2, '0')} دقيقة (${val} ثانية)`;
    } else {
      timerVal.textContent = `${val} ثانية`;
    }
  });
}

// Safety Cover Skip Event Listeners
if (safetyCover) {
  safetyCover.addEventListener('click', (e) => {
    e.stopPropagation();
    safetyWrapper.classList.add('cover-open');
  });
}

if (btnSkipStage) {
  btnSkipStage.addEventListener('click', () => {
    socket.emit('skipStage');
    safetyWrapper.classList.remove('cover-open');
  });
}

document.addEventListener('click', (e) => {
  if (safetyWrapper && !safetyWrapper.contains(e.target)) {
    safetyWrapper.classList.remove('cover-open');
  }
});

// ==========================================
// SOCKET INCOMING EVENTS
// ==========================================

// Joined Room successfully
socket.on('roomJoined', ({ roomCode, playerId, isHost: hostStatus }) => {
  myRoomCode = roomCode;
  myPlayerId = playerId;
  isHost = hostStatus;
  
  // Show header room badge
  badgeCode.textContent = roomCode;
  roomBadge.classList.remove('hidden');
  
  // Transition to Lobby
  showScreen('lobby');
});

// Handle server errors
socket.on('errorMsg', (msg) => {
  showToast(msg);
  // Re-enable question elements in case of failure
  if (currentRoomState === 'QUESTIONS') {
    inputQuestion.disabled = false;
    btnSubmitQuestion.disabled = false;
    btnSubmitQuestion.innerHTML = '✅ إرسال سؤالي';
  }
});

// Core Game Sync Listener
socket.on('roomUpdated', (room) => {
  const prevState = currentRoomState;
  currentRoomState = room.state;

  // Handle state reset / transitions
  if (prevState !== currentRoomState) {
    resetStateUI();
  }

  // Render Host Skip Button
  if (isHost && (room.state === 'VOTING' || room.state === 'RESULTS')) {
    hostSkipContainer.classList.remove('hidden');
  } else {
    hostSkipContainer.classList.add('hidden');
    if (safetyWrapper) {
      safetyWrapper.classList.remove('cover-open');
    }
  }

  // Render current view depending on room state
  switch (room.state) {
    case 'LOBBY':
      renderLobby(room);
      break;
    case 'QUESTIONS':
      renderQuestions(room);
      break;
    case 'VOTING':
      renderVoting(room);
      break;
    case 'RESULTS':
      renderResults(room);
      break;
    case 'GAME_OVER':
      renderGameOver(room);
      break;
  }
});

// Helper to reset inputs/buttons when shifting between game stages
function resetStateUI() {
  // Questions phase resets
  inputQuestion.value = '';
  inputQuestion.disabled = false;
  btnSubmitQuestion.disabled = false;
  btnSubmitQuestion.innerHTML = '✅ إرسال سؤالي';

  // Voting resets
  myVotedCandidateId = null;
}

// ==========================================
// RENDERING FUNCTIONS FOR EACH STATE
// ==========================================

// 1. LOBBY STATE
function renderLobby(room) {
  showScreen('lobby');
  
  // Update count and code display
  lobbyCodeDisplay.textContent = room.code;
  lobbyCount.textContent = room.players.length;

  // Clean list and render players
  lobbyPlayersList.innerHTML = '';
  room.players.forEach(p => {
    const li = document.createElement('li');
    
    // First letter of name as logo avatar
    const avatarChar = p.name.charAt(0).toUpperCase();
    
    li.innerHTML = `
      <div class="player-info">
        <div class="player-avatar">${avatarChar}</div>
        <span class="player-name">${p.name} ${p.id === myPlayerId ? ' (أنت) ' : ''}</span>
      </div>
      ${p.isHost ? '<span class="player-host-tag">المضيف 👑</span>' : ''}
    `;
    lobbyPlayersList.appendChild(li);
  });

  // Host vs Guest Actions
  if (isHost) {
    btnStartGame.classList.remove('hidden');
    hostStartMsg.classList.add('hidden');
    lobbySettings.classList.remove('hidden');
    
    // Disable start button if not enough players
    if (room.players.length < 2) {
      btnStartGame.disabled = true;
      btnStartGame.innerHTML = '🚀 ابدأ اللعبة (تحتاج لاعبين على الأقل)';
      btnStartGame.style.opacity = '0.6';
    } else {
      btnStartGame.disabled = false;
      btnStartGame.innerHTML = '🚀 ابدأ اللعبة الآن';
      btnStartGame.style.opacity = '1';
    }
  } else {
    btnStartGame.classList.add('hidden');
    hostStartMsg.classList.remove('hidden');
    lobbySettings.classList.add('hidden');
  }
}

// 2. QUESTIONS STATE
function renderQuestions(room) {
  showScreen('questions');

  // Update timer display
  if (room.timeRemaining !== undefined && room.questionDuration !== undefined) {
    timerSecondsText.textContent = `${room.timeRemaining} ثانية`;
    const percent = (room.timeRemaining / room.questionDuration) * 100;
    timerProgressFill.style.width = `${percent}%`;

    // Dynamic warning color change when timer is low
    if (room.timeRemaining <= 10) {
      timerProgressFill.style.background = 'linear-gradient(90deg, #ef4444 0%, #dc2626 100%)';
      timerSecondsText.style.color = '#ef4444';
    } else {
      timerProgressFill.style.background = 'linear-gradient(90deg, #f59e0b 0%, #ef4444 100%)';
      timerSecondsText.style.color = 'var(--text-glow)';
    }
  }

  // Update lists of who submitted questions
  questionsPlayersStatus.innerHTML = '';
  room.players.forEach(p => {
    const li = document.createElement('li');
    const statusText = p.hasSubmittedQuestion ? 'جاهز ✅' : 'يكتب... ✍️';
    const statusClass = p.hasSubmittedQuestion ? 'status-ready' : 'status-pending';

    li.innerHTML = `
      <span class="player-name">${p.name} ${p.id === myPlayerId ? ' (أنت) ' : ''}</span>
      <span class="status-badge ${statusClass}">${statusText}</span>
    `;
    questionsPlayersStatus.appendChild(li);
  });
}

// 3. VOTING STATE
function renderVoting(room) {
  showScreen('voting');

  // Question indicators
  currentQNum.textContent = room.currentQuestionNumber;
  totalQNum.textContent = room.totalQuestions;
  votingQuestionText.innerHTML = `اختر شخصاً <span class="text-highlight">${room.currentQuestion.text}</span>`;

  // Render Candidates Grid
  votingCandidates.innerHTML = '';
  
  // Find current player voting status
  const me = room.players.find(p => p.id === myPlayerId);
  const IHaveVoted = me ? me.hasVoted : false;

  room.players.forEach(p => {
    const btn = document.createElement('button');
    btn.className = 'btn-candidate';
    btn.textContent = p.name;
    
    if (p.id === myPlayerId) {
      // Cannot vote for self
      btn.disabled = true;
      btn.classList.add('btn-candidate-self');
      btn.textContent = `${p.name} (أنت)`;
    } else if (IHaveVoted) {
      btn.disabled = true;
      if (myVotedCandidateId === p.id) {
        btn.classList.add('voted-target');
        btn.innerHTML = `⭐ ${p.name}`;
      }
    } else {
      btn.addEventListener('click', () => {
        myVotedCandidateId = p.id;
        socket.emit('submitVote', { votedPlayerId: p.id });
      });
    }
    votingCandidates.appendChild(btn);
  });

  // Render Vote Completion Status
  votingPlayersStatus.innerHTML = '';
  room.players.forEach(p => {
    const li = document.createElement('li');
    const statusText = p.hasVoted ? 'تم التصويت 🗳️' : 'يفكر... 🤔';
    const statusClass = p.hasVoted ? 'status-ready' : 'status-pending';

    li.innerHTML = `
      <span class="player-name">${p.name} ${p.id === myPlayerId ? ' (أنت) ' : ''}</span>
      <span class="status-badge ${statusClass}">${statusText}</span>
    `;
    votingPlayersStatus.appendChild(li);
  });
}

// 4. RESULTS STATE
function renderResults(room) {
  showScreen('results');

  // Fill in active question
  resultsQuestionText.innerHTML = `اختر شخصاً <span class="text-highlight">${room.currentQuestion.text}</span>`;

  // Calculate total votes in this round
  const totalVotes = room.currentQuestion.totalVotes || 1; // Avoid divide by zero

  // Render Results list
  resultsList.innerHTML = '';
  room.results.forEach(res => {
    const percentage = Math.round((res.votesCount / totalVotes) * 100);
    
    const wrapper = document.createElement('div');
    wrapper.className = 'result-bar-wrapper';
    
    wrapper.innerHTML = `
      <div class="result-bar-info">
        <span>${res.name} ${res.id === myPlayerId ? ' (أنت) ' : ''}</span>
        <span class="votes-count-label">${res.votesCount} أصوات (${percentage}%)</span>
      </div>
      <div class="result-bar-bg">
        <div class="result-bar-fill" id="bar-fill-${res.id}" style="width: 0%"></div>
      </div>
    `;
    
    resultsList.appendChild(wrapper);

    // Dynamic animation after printing to expand bars smoothly
    setTimeout(() => {
      const fillBar = document.getElementById(`bar-fill-${res.id}`);
      if (fillBar) {
        fillBar.style.width = `${percentage}%`;
      }
    }, 100);
  });

  // Action Buttons
  if (isHost) {
    btnNextQuestion.classList.remove('hidden');
    hostNextMsg.classList.add('hidden');
    
    const isLastQ = room.currentQuestionNumber >= room.totalQuestions;
    btnNextQuestion.innerHTML = isLastQ ? '🏁 عرض النتائج النهائية' : 'السؤال التالي ➡️';
  } else {
    btnNextQuestion.classList.add('hidden');
    hostNextMsg.classList.remove('hidden');
  }
}

// 5. GAME OVER STATE
function renderGameOver(room) {
  showScreen('gameover');

  // Render final leaderboards sorted by cumulative votes
  finalLeaderboardList.innerHTML = '';
  room.finalLeaderboard.forEach((p, idx) => {
    const rank = idx + 1;
    let rankClass = 'rank-other';
    
    if (rank === 1) rankClass = 'rank-1';
    else if (rank === 2) rankClass = 'rank-2';
    else if (rank === 3) rankClass = 'rank-3';

    const row = document.createElement('div');
    row.className = 'leaderboard-row';
    row.innerHTML = `
      <div class="leaderboard-player-info">
        <div class="leaderboard-rank ${rankClass}">${rank}</div>
        <span class="leaderboard-name">${p.name} ${p.id === myPlayerId ? ' (أنت) ' : ''}</span>
      </div>
      <span class="leaderboard-score">${p.score} <span class="leaderboard-score-unit">صوت</span></span>
    `;
    
    finalLeaderboardList.appendChild(row);
  });

  // Restart settings
  if (isHost) {
    btnRestartGame.classList.remove('hidden');
  } else {
    btnRestartGame.classList.add('hidden');
  }
}
