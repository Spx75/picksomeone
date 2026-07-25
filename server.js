const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;

// Serve static files from the 'public' directory
app.use(express.static(path.join(__dirname, 'public')));

// Store active game rooms
// Key: roomCode (e.g., 'ABCD'), Value: room object
const rooms = new Map();

// Helper to generate a unique 4-character uppercase room code
function generateRoomCode() {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let code;
  do {
    code = '';
    for (let i = 0; i < 4; i++) {
      code += chars.charAt(Math.floor(Math.random() * chars.length));
    }
  } while (rooms.has(code));
  return code;
}

// Helper to get room data formatted for clients (stripping private/sensitive data if necessary)
function getRoomData(room) {
  return {
    code: room.code,
    state: room.state,
    timeRemaining: room.timeRemaining,
    questionDuration: room.questionDuration,
    players: room.players.map(p => ({
      id: p.id,
      name: p.name,
      isHost: p.isHost,
      hasSubmittedQuestion: !!p.question,
      hasVoted: p.hasVoted,
      score: p.score // Cumulative score/votes
    })),
    currentQuestion: room.state === 'VOTING' || room.state === 'RESULTS' 
      ? {
          text: room.questionsPool[room.currentQuestionIndex].text,
          totalVotes: Object.values(room.questionsPool[room.currentQuestionIndex].votes).reduce((a, b) => a + b, 0)
        }
      : null,
    results: room.state === 'RESULTS' ? getRoundResults(room) : null,
    finalLeaderboard: room.state === 'GAME_OVER' ? getFinalLeaderboard(room) : null,
    totalQuestions: room.questionsPool ? room.questionsPool.length : 0,
    currentQuestionNumber: room.currentQuestionIndex + 1
  };
}

// Calculate results for the current voting round
function getRoundResults(room) {
  const currentQ = room.questionsPool[room.currentQuestionIndex];
  const votes = currentQ.votes; // { playerId: voteCount }
  
  // Format results: mapping each player to their vote count in this round
  return room.players.map(p => ({
    id: p.id,
    name: p.name,
    votesCount: votes[p.id] || 0
  })).sort((a, b) => b.votesCount - a.votesCount);
}

// Get the final leaderboard sorted by cumulative score
function getFinalLeaderboard(room) {
  return [...room.players].sort((a, b) => b.score - a.score);
}

io.on('connection', (socket) => {
  console.log(`Connected client: ${socket.id}`);

  // Track room and name on socket instance for easy cleanup
  let currentRoomCode = null;

  // 1. Create Room
  socket.on('createRoom', ({ playerName }) => {
    if (!playerName || playerName.trim() === '') {
      return socket.emit('errorMsg', 'الرجاء إدخال اسم صالح.');
    }

    const code = generateRoomCode();
    const newPlayer = {
      id: socket.id,
      name: playerName.trim(),
      isHost: true,
      question: null,
      votedFor: null,
      hasVoted: false,
      score: 0
    };

    const room = {
      code,
      state: 'LOBBY', // LOBBY, QUESTIONS, VOTING, RESULTS, GAME_OVER
      players: [newPlayer],
      questionsPool: [],
      currentQuestionIndex: 0,
      questionDuration: 60,
      timeRemaining: 60,
      timerInterval: null
    };

    rooms.set(code, room);
    currentRoomCode = code;
    socket.join(code);

    socket.emit('roomJoined', { roomCode: code, playerId: socket.id, isHost: true });
    io.to(code).emit('roomUpdated', getRoomData(room));
    console.log(`Room ${code} created by ${playerName}`);
  });

  // 2. Join Room
  socket.on('joinRoom', ({ roomCode, playerName }) => {
    if (!roomCode || !playerName || playerName.trim() === '') {
      return socket.emit('errorMsg', 'الرجاء التأكد من إدخال كود الغرفة والاسم.');
    }

    const code = roomCode.trim().toUpperCase();
    const room = rooms.get(code);

    if (!room) {
      return socket.emit('errorMsg', 'الغرفة غير موجودة. تأكد من الكود.');
    }

    if (room.state !== 'LOBBY') {
      return socket.emit('errorMsg', 'لا يمكن الانضمام للغرفة حالياً، اللعبة بدأت بالفعل.');
    }

    // Check for duplicate names
    const nameExists = room.players.some(p => p.name.toLowerCase() === playerName.trim().toLowerCase());
    if (nameExists) {
      return socket.emit('errorMsg', 'هذا الاسم مستخدم بالفعل في الغرفة. اختر اسماً آخر.');
    }

    const newPlayer = {
      id: socket.id,
      name: playerName.trim(),
      isHost: false,
      question: null,
      votedFor: null,
      hasVoted: false,
      score: 0
    };

    room.players.push(newPlayer);
    currentRoomCode = code;
    socket.join(code);

    socket.emit('roomJoined', { roomCode: code, playerId: socket.id, isHost: false });
    io.to(code).emit('roomUpdated', getRoomData(room));
    console.log(`Player ${playerName} joined room ${code}`);
  });

  // 3. Start Game (Host only)
  socket.on('startGame', ({ questionDuration }) => {
    const room = rooms.get(currentRoomCode);
    if (!room) return;

    // Only host can start
    const player = room.players.find(p => p.id === socket.id);
    if (!player || !player.isHost) {
      return socket.emit('errorMsg', 'فقط منشئ الغرفة يمكنه بدء اللعبة.');
    }

    if (room.players.length < 2) {
      return socket.emit('errorMsg', 'يجب وجود لاعبين على الأقل لبدء اللعبة.');
    }

    // Set countdown configurations
    room.questionDuration = parseInt(questionDuration) || 60;
    room.timeRemaining = room.questionDuration;

    // Clear any existing timer
    if (room.timerInterval) {
      clearInterval(room.timerInterval);
    }

    room.state = 'QUESTIONS';
    room.questionsPool = [];
    room.currentQuestionIndex = 0;
    
    // Reset player submissions
    room.players.forEach(p => {
      p.question = null;
      p.votedFor = null;
      p.hasVoted = false;
      p.score = 0;
    });

    // Start timer interval on server
    room.timerInterval = setInterval(() => {
      room.timeRemaining--;

      if (room.timeRemaining <= 0) {
        clearInterval(room.timerInterval);
        room.timerInterval = null;

        // Collect only the submitted questions (ignore players who didn't submit)
        room.questionsPool = [];
        room.players.forEach(p => {
          if (p.question) {
            room.questionsPool.push({
              text: p.question,
              authorId: p.id,
              votes: {}
            });
          }
        });

        if (room.questionsPool.length > 0) {
          room.questionsPool.sort(() => Math.random() - 0.5);
          room.state = 'VOTING';
          room.currentQuestionIndex = 0;
          room.players.forEach(p => {
            p.votedFor = null;
            p.hasVoted = false;
          });
        } else {
          // If no questions were submitted at all, return to Lobby and show error toast
          room.state = 'LOBBY';
          io.to(room.code).emit('errorMsg', 'انتهى الوقت ولم يتم إدخال أي سؤال!');
        }
      }

      io.to(room.code).emit('roomUpdated', getRoomData(room));
    }, 1000);

    io.to(currentRoomCode).emit('roomUpdated', getRoomData(room));
    console.log(`Game started in room ${currentRoomCode} with duration ${room.questionDuration}s`);
  });

  // 4. Submit Question
  socket.on('submitQuestion', ({ questionText }) => {
    const room = rooms.get(currentRoomCode);
    if (!room || room.state !== 'QUESTIONS') return;

    if (!questionText || questionText.trim() === '') {
      return socket.emit('errorMsg', 'الرجاء إدخال سؤال صالح.');
    }

    const player = room.players.find(p => p.id === socket.id);
    if (!player) return;

    player.question = questionText.trim();

    // Check if all active players have submitted
    const allSubmitted = room.players.every(p => !!p.question);

    if (allSubmitted) {
      // Clear countdown timer
      if (room.timerInterval) {
        clearInterval(room.timerInterval);
        room.timerInterval = null;
      }

      // Gather all questions into the pool and shuffle them
      room.questionsPool = room.players.map(p => ({
        text: p.question,
        authorId: p.id,
        votes: {} // Map to hold round votes { votedPlayerId: count }
      }));

      // Shuffle pool
      room.questionsPool.sort(() => Math.random() - 0.5);

      // Transition to voting phase for the first question
      room.state = 'VOTING';
      room.currentQuestionIndex = 0;
      
      // Reset voting flags for the first round
      room.players.forEach(p => {
        p.votedFor = null;
        p.hasVoted = false;
      });
    }

    io.to(currentRoomCode).emit('roomUpdated', getRoomData(room));
  });

  // 5. Submit Vote
  socket.on('submitVote', ({ votedPlayerId }) => {
    const room = rooms.get(currentRoomCode);
    if (!room || room.state !== 'VOTING') return;

    const player = room.players.find(p => p.id === socket.id);
    if (!player || player.hasVoted) return;

    // Check if voted player exists in the room
    const targetPlayer = room.players.find(p => p.id === votedPlayerId);
    if (!targetPlayer) {
      return socket.emit('errorMsg', 'اللاعب المختار غير موجود.');
    }

    // Prevent voting for oneself
    if (votedPlayerId === socket.id) {
      return socket.emit('errorMsg', 'لا يمكنك التصويت لنفسك!');
    }

    player.votedFor = votedPlayerId;
    player.hasVoted = true;

    // Check if all players have voted
    const allVoted = room.players.every(p => p.hasVoted);

    if (allVoted) {
      const currentQ = room.questionsPool[room.currentQuestionIndex];
      // Initialize votes count map
      currentQ.votes = {};
      room.players.forEach(p => {
        currentQ.votes[p.id] = 0;
      });

      // Count votes & accumulate total score
      room.players.forEach(p => {
        if (p.votedFor) {
          currentQ.votes[p.votedFor] = (currentQ.votes[p.votedFor] || 0) + 1;
        }
      });

      // Add round votes to cumulative player scores
      room.players.forEach(p => {
        const roundVotes = currentQ.votes[p.id] || 0;
        p.score += roundVotes;
      });

      room.state = 'RESULTS';
    }

    io.to(currentRoomCode).emit('roomUpdated', getRoomData(room));
  });

  // 6. Next Question (Host only)
  socket.on('nextQuestion', () => {
    const room = rooms.get(currentRoomCode);
    if (!room || room.state !== 'RESULTS') return;

    // Check if host
    const player = room.players.find(p => p.id === socket.id);
    if (!player || !player.isHost) {
      return socket.emit('errorMsg', 'فقط منشئ الغرفة يمكنه الانتقال للسؤال التالي.');
    }

    // Advance index
    room.currentQuestionIndex++;

    if (room.currentQuestionIndex >= room.questionsPool.length) {
      // No more questions, go to final leaderboard
      room.state = 'GAME_OVER';
    } else {
      // Move to voting phase for the next question
      room.state = 'VOTING';
      // Reset player voting flags
      room.players.forEach(p => {
        p.votedFor = null;
        p.hasVoted = false;
      });
    }

    io.to(currentRoomCode).emit('roomUpdated', getRoomData(room));
  });

  // 7. Restart Game / Back to Lobby (Host only)
  socket.on('restartGame', () => {
    const room = rooms.get(currentRoomCode);
    if (!room) return;

    const player = room.players.find(p => p.id === socket.id);
    if (!player || !player.isHost) {
      return socket.emit('errorMsg', 'فقط منشئ الغرفة يمكنه إعادة اللعب.');
    }

    if (room.timerInterval) {
      clearInterval(room.timerInterval);
      room.timerInterval = null;
    }

    room.state = 'LOBBY';
    room.questionsPool = [];
    room.currentQuestionIndex = 0;
    room.players.forEach(p => {
      p.question = null;
      p.votedFor = null;
      p.hasVoted = false;
      p.score = 0;
    });

    io.to(currentRoomCode).emit('roomUpdated', getRoomData(room));
  });

  // 7.5 Skip Stage (Host only)
  socket.on('skipStage', () => {
    const room = rooms.get(currentRoomCode);
    if (!room) return;

    // Check if player is the host
    const player = room.players.find(p => p.id === socket.id);
    if (!player || !player.isHost) {
      return socket.emit('errorMsg', 'فقط منشئ الغرفة يمكنه تخطي المرحلة.');
    }

    if (room.state === 'VOTING') {
      // Force tally votes and switch to results
      const currentQ = room.questionsPool[room.currentQuestionIndex];
      
      // Reset votes counts
      currentQ.votes = {};
      room.players.forEach(p => {
        currentQ.votes[p.id] = 0;
      });

      // Recount only the submitted votes so far
      room.players.forEach(p => {
        if (p.votedFor) {
          currentQ.votes[p.votedFor] = (currentQ.votes[p.votedFor] || 0) + 1;
        }
      });

      // Add to cumulative scores
      room.players.forEach(p => {
        const roundVotes = currentQ.votes[p.id] || 0;
        p.score += roundVotes;
      });

      room.state = 'RESULTS';
      io.to(room.code).emit('roomUpdated', getRoomData(room));
      console.log(`Host skipped voting in room ${room.code}`);

    } else if (room.state === 'RESULTS') {
      // Force next question or game over
      room.currentQuestionIndex++;

      if (room.currentQuestionIndex >= room.questionsPool.length) {
        room.state = 'GAME_OVER';
      } else {
        room.state = 'VOTING';
        room.players.forEach(p => {
          p.votedFor = null;
          p.hasVoted = false;
        });
      }
      io.to(room.code).emit('roomUpdated', getRoomData(room));
      console.log(`Host skipped results in room ${room.code}`);
    }
  });

  // 8. Disconnect / Player Leave
  socket.on('disconnect', () => {
    console.log(`Client disconnected: ${socket.id}`);
    if (currentRoomCode) {
      const room = rooms.get(currentRoomCode);
      if (room) {
        // Find player details before removing
        const playerIndex = room.players.findIndex(p => p.id === socket.id);
        if (playerIndex !== -1) {
          const removedPlayer = room.players[playerIndex];
          room.players.splice(playerIndex, 1);
          console.log(`Player ${removedPlayer.name} removed from room ${currentRoomCode}`);

          if (room.players.length === 0) {
            // Room is empty, delete it
            if (room.timerInterval) {
              clearInterval(room.timerInterval);
            }
            rooms.delete(currentRoomCode);
            console.log(`Room ${currentRoomCode} deleted because it is empty.`);
          } else {
            // If the host disconnected, assign host to the next player
            if (removedPlayer.isHost) {
              room.players[0].isHost = true;
              console.log(`Host transfer in room ${currentRoomCode} to ${room.players[0].name}`);
            }

            // If game is in progress, check if the removal triggers game phase shifts
            if (room.state === 'QUESTIONS') {
              const allSubmitted = room.players.every(p => !!p.question);
              if (allSubmitted && room.players.length >= 2) {
                if (room.timerInterval) {
                  clearInterval(room.timerInterval);
                  room.timerInterval = null;
                }
                room.questionsPool = room.players.map(p => ({
                  text: p.question,
                  authorId: p.id,
                  votes: {}
                }));
                room.questionsPool.sort(() => Math.random() - 0.5);
                room.state = 'VOTING';
                room.currentQuestionIndex = 0;
                room.players.forEach(p => {
                  p.votedFor = null;
                  p.hasVoted = false;
                });
              }
            } else if (room.state === 'VOTING') {
              const allVoted = room.players.every(p => p.hasVoted);
              if (allVoted) {
                const currentQ = room.questionsPool[room.currentQuestionIndex];
                currentQ.votes = {};
                room.players.forEach(p => { currentQ.votes[p.id] = 0; });
                room.players.forEach(p => {
                  if (p.votedFor) {
                    currentQ.votes[p.votedFor] = (currentQ.votes[p.votedFor] || 0) + 1;
                  }
                });
                room.players.forEach(p => {
                  p.score += (currentQ.votes[p.id] || 0);
                });
                room.state = 'RESULTS';
              }
            }

            // Update room
            io.to(currentRoomCode).emit('roomUpdated', getRoomData(room));
          }
        }
      }
    }
  });
});

server.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
  console.log(`Local URL: http://localhost:${PORT}`);
});
