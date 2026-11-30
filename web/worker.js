// Runs the engine off the main thread so the page stays responsive while it thinks.
importScripts('engine.js');

let api = null;
const ready = createEngine().then((Module) => {
  api = {
    newGame: Module.cwrap('engine_new_game', null, []),
    setPosition: Module.cwrap('engine_set_position', 'number', ['string']),
    playMove: Module.cwrap('engine_play_move', 'number', ['string']),
    bestMove: Module.cwrap('engine_best_move', 'string', ['number', 'number']),
    fen: Module.cwrap('engine_fen', 'string', []),
    legalMoves: Module.cwrap('engine_legal_moves', 'string', []),
    result: Module.cwrap('engine_result', 'number', []),
    inCheck: Module.cwrap('engine_in_check', 'number', []),
    analyze: Module.cwrap('engine_analyze', 'string', ['string', 'string', 'number', 'number']),
    replayLines: Module.cwrap('engine_replay_lines', 'string', ['string']),
    heat: Module.cwrap('engine_heat', 'string', []),
    rootEffort: Module.cwrap('engine_root_effort', 'string', []),
  };
  api.newGame();
});

// Where the last search spent its effort: squares (64 counts) and the root moves with how much each was searched.
function heatMap() {
  return {
    squares: api.heat().split(',').map(Number),
    moves: api.rootEffort().split(',').filter(Boolean).map((t) => { const [uci, n] = t.split(' '); return { uci, n: Number(n) }; }),
  };
}

// Every request is {id, cmd, arg}; the reply is {id, value}.
onmessage = async (e) => {
  await ready;
  const { id, cmd, arg } = e.data;
  let value;
  switch (cmd) {
    case 'newGame': api.newGame(); value = api.fen(); break;
    case 'setPosition': value = api.setPosition(arg); break;
    case 'play': value = api.playMove(arg); break;
    case 'think': value = api.bestMove(arg.ms, arg.depth); break;
    case 'analyze': value = JSON.parse(api.analyze(arg.fen, arg.uci, arg.ms, arg.depth)); break;
    case 'replay': value = api.replayLines(arg); break;
    case 'heat': value = heatMap(); break;
    // Search a position and read its heat map in one step. The engine keeps a single heat map for "the last
    // search", so doing this as three separate requests would let another search (a move review) slip in between.
    case 'heatSearch':
      api.setPosition(arg.fen);
      api.bestMove(arg.ms, arg.depth);
      value = heatMap();
      break;
    case 'state':
      value = {
        fen: api.fen(),
        legal: api.legalMoves().split(' ').filter(Boolean),
        result: api.result(),
        inCheck: api.inCheck() === 1,
      };
      break;
    default: value = null;
  }
  postMessage({ id, value });
};
