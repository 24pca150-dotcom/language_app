import 'dart:math';

import 'package:flutter/material.dart';
import 'package:flutter/scheduler.dart';

import '../services/game_audio_service.dart';
import '../services/game_service.dart';
import 'activity_practice_screen.dart' show plainText;

/// The three "question → pick the right answer" arcade games the admin builds
/// (same data as the web player): Fish Catcher, Frog Jump and Whack-a-Word.
///
/// Data: { speed: 'gentle' | 'normal' | 'fast', rounds: [{ question, options: [{ text, isCorrect }] }] }
enum RoundsGameMode { fish, frog, whack }

RoundsGameMode? roundsGameModeOf(String type) {
  final t = type.toLowerCase().replaceAll(RegExp(r'[^a-z]'), '');
  if (t.contains('fish')) return RoundsGameMode.fish;
  if (t.contains('frog')) return RoundsGameMode.frog;
  if (t.contains('whack') || t.contains('mole')) return RoundsGameMode.whack;
  return null;
}

class _Option {
  final String text;
  final bool isCorrect;
  const _Option(this.text, this.isCorrect);
}

class _Round {
  final String question;
  final List<_Option> options;
  const _Round(this.question, this.options);
}

/// One moving answer on screen: a fish, a lily pad or a mole.
class _Target {
  final _Option option;
  final Color color;
  double x; // centre, 0..1 of the play area width
  double y; // centre, 0..1 of the play area height
  double dir;
  double speed; // play-area widths per second
  // Whack-a-Word: how long the mole stays up / is hidden
  double timer;
  bool up;
  _Target({
    required this.option,
    required this.color,
    required this.x,
    required this.y,
    this.dir = 1,
    this.speed = 0,
    this.timer = 0,
    this.up = true,
  });
}

class RoundsGameScreen extends StatefulWidget {
  final String title;
  final RoundsGameMode mode;
  final Map<String, dynamic>? data;

  const RoundsGameScreen({super.key, required this.title, required this.mode, this.data});

  @override
  State<RoundsGameScreen> createState() => _RoundsGameScreenState();
}

class _RoundsGameScreenState extends State<RoundsGameScreen> with SingleTickerProviderStateMixin {
  static const _colors = [Color(0xFFF97316), Color(0xFFEC4899), Color(0xFF8B5CF6), Color(0xFF14B8A6)];

  final _rand = Random();
  late final Ticker _ticker;
  Duration _lastTick = Duration.zero;

  List<_Round> _rounds = [];
  double _speedFactor = 1;
  int _roundIndex = 0;
  int _lives = 5;
  int _score = 0;
  int _correctHits = 0;
  String _state = 'playing'; // playing | won | lost

  List<_Target> _targets = [];
  bool _locked = false;
  _Target? _picked;
  bool? _pickedCorrect;

  // Fish Catcher: boat and hook
  double _boatX = 0.5;
  double _hookY = 0; // 0..1 of the play area height, 0 = hook at the boat
  _Target? _hookTarget;

  // Frog Jump: 0 = sitting on the bank, 1 = landed on the pad
  double _jump = 0;
  _Target? _jumpTarget;

  @override
  void initState() {
    super.initState();
    _parseData();
    _ticker = createTicker(_onTick);
    if (_rounds.isNotEmpty) {
      _setupRound();
      _ticker.start();
    }
  }

  @override
  void dispose() {
    _ticker.dispose();
    super.dispose();
  }

  // ---------------------------------------------------------------------------
  // Data
  // ---------------------------------------------------------------------------

  void _parseData() {
    final data = widget.data ?? const <String, dynamic>{};
    final speed = (data['speed'] ?? 'normal').toString();
    _speedFactor = speed == 'gentle' ? 0.75 : (speed == 'fast' ? 1.35 : 1);

    _Option toOption(dynamic o) {
      if (o is Map) {
        return _Option(
          plainText(o['text'] ?? o['option_text'] ?? '').trim(),
          o['isCorrect'] == true || o['is_correct'] == true || o['is_correct'] == 1,
        );
      }
      return _Option(plainText(o).trim(), false);
    }

    final raw = <_Round>[];
    if (data['rounds'] is List) {
      for (final r in (data['rounds'] as List).whereType<Map>()) {
        final opts = (r['options'] is List ? r['options'] as List : const []).map(toOption).toList();
        raw.add(_Round(plainText(r['question'] ?? '').trim(), opts));
      }
    } else if (data['options'] is List) {
      raw.add(_Round(plainText(data['question'] ?? data['title'] ?? '').trim(), (data['options'] as List).map(toOption).toList()));
    }

    // Playable rounds only: 2+ options and exactly one correct answer (the first marked one wins)
    _rounds = [];
    for (final r in raw) {
      final opts = r.options.where((o) => o.text.isNotEmpty).take(4).toList();
      final firstCorrect = opts.indexWhere((o) => o.isCorrect);
      if (opts.length < 2 || firstCorrect < 0) continue;
      _rounds.add(_Round(r.question, [for (var i = 0; i < opts.length; i++) _Option(opts[i].text, i == firstCorrect)]));
    }
  }

  _Round get _round => _rounds[_roundIndex];

  // ---------------------------------------------------------------------------
  // Rounds
  // ---------------------------------------------------------------------------

  void _setupRound() {
    final opts = [..._round.options]..shuffle(_rand);
    _locked = false;
    _picked = null;
    _pickedCorrect = null;
    _hookTarget = null;
    _hookY = 0;
    _jump = 0;
    _jumpTarget = null;

    final n = opts.length;
    switch (widget.mode) {
      case RoundsGameMode.fish:
        // One fish per lane under the water, swimming left/right
        _targets = [
          for (var i = 0; i < n; i++)
            _Target(
              option: opts[i],
              color: _colors[i % _colors.length],
              x: 0.15 + _rand.nextDouble() * 0.7,
              y: n == 1 ? 0.55 : 0.32 + i * (0.54 / (n - 1)),
              dir: _rand.nextBool() ? 1 : -1,
              speed: (0.12 + _rand.nextDouble() * 0.1) * _speedFactor,
            ),
        ];
        break;
      case RoundsGameMode.frog:
        // Lily pads drifting on two rows of the river
        _targets = [
          for (var i = 0; i < n; i++)
            _Target(
              option: opts[i],
              color: _colors[i % _colors.length],
              x: (i % 2 == 0 ? 0.28 : 0.72) + (_rand.nextDouble() - 0.5) * 0.1,
              y: i < 2 ? 0.22 : 0.48,
              dir: i % 2 == 0 ? 1 : -1,
              speed: (0.06 + _rand.nextDouble() * 0.05) * _speedFactor,
            ),
        ];
        break;
      case RoundsGameMode.whack:
        // Six holes; every answer gets its own hole and pops up now and then
        final holes = List.generate(6, (i) => i)..shuffle(_rand);
        _targets = [
          for (var i = 0; i < n; i++)
            _Target(
              option: opts[i],
              color: _colors[i % _colors.length],
              x: [0.18, 0.5, 0.82][holes[i] % 3],
              y: holes[i] < 3 ? 0.3 : 0.72,
              up: false,
              timer: 0.2 + _rand.nextDouble() * 0.8,
            ),
        ];
        break;
    }
  }

  void _pick(_Target t) {
    if (_locked || _state != 'playing') return;
    if (widget.mode == RoundsGameMode.whack && !t.up) return;
    setState(() {
      _locked = true;
      switch (widget.mode) {
        case RoundsGameMode.fish:
          _hookTarget = t; // the hook drops; the answer is checked when it reaches the fish
          GameAudioService.playKnifeSlice();
          break;
        case RoundsGameMode.frog:
          _jumpTarget = t; // the frog jumps; the answer is checked when it lands
          _jump = 0;
          break;
        case RoundsGameMode.whack:
          _resolve(t);
          break;
      }
    });
  }

  void _resolve(_Target t) {
    _picked = t;
    _pickedCorrect = t.option.isCorrect;
    if (t.option.isCorrect) {
      _correctHits++;
      _score += 100;
      GameAudioService.playCorrectDing();
      Future.delayed(const Duration(milliseconds: 1000), _nextRound);
    } else {
      _lives = max(0, _lives - 1);
      GameAudioService.playWrongBuzz();
      if (_lives <= 0) {
        Future.delayed(const Duration(milliseconds: 900), () => _finish(false));
      } else {
        // Give the learner a moment to see the right answer
        Future.delayed(const Duration(milliseconds: 1500), _nextRound);
      }
    }
  }

  void _nextRound() {
    if (!mounted || _state != 'playing') return;
    if (_roundIndex + 1 >= _rounds.length) {
      _finish(true);
      return;
    }
    setState(() {
      _roundIndex++;
      _setupRound();
    });
  }

  void _finish(bool won) {
    if (!mounted) return;
    _ticker.stop();
    setState(() => _state = won ? 'won' : 'lost');
    if (won) GameAudioService.playVictoryFanfare();
    final total = _rounds.length;
    final accuracy = total > 0 ? ((_correctHits / total) * 100).round() : 0;
    GameService.recordActivity(
      widget.mode == RoundsGameMode.fish ? 'fish_catcher' : (widget.mode == RoundsGameMode.frog ? 'frog_jump' : 'whack_word'),
      score: accuracy.clamp(1, 100),
    );
  }

  void _restart() {
    setState(() {
      _roundIndex = 0;
      _lives = 5;
      _score = 0;
      _correctHits = 0;
      _state = 'playing';
      _lastTick = Duration.zero;
      _setupRound();
    });
    _ticker.start();
  }

  // ---------------------------------------------------------------------------
  // Animation loop
  // ---------------------------------------------------------------------------

  void _onTick(Duration elapsed) {
    final dt = ((elapsed - _lastTick).inMicroseconds / 1e6).clamp(0.0, 0.05);
    _lastTick = elapsed;
    if (_state != 'playing') return;

    switch (widget.mode) {
      case RoundsGameMode.fish:
        for (final f in _targets) {
          if (f == _hookTarget || _picked != null) continue;
          f.x += f.dir * f.speed * dt;
          if (f.x < 0.12 || f.x > 0.88) {
            f.dir = -f.dir;
            f.x = f.x.clamp(0.12, 0.88);
          }
        }
        final hook = _hookTarget;
        if (hook != null && _picked == null) {
          _boatX += (hook.x - _boatX) * min(1, dt * 10);
          if ((hook.x - _boatX).abs() < 0.02) {
            _hookY = min(hook.y, _hookY + dt * 1.6);
            if (_hookY >= hook.y) _resolve(hook);
          }
        } else if (_picked != null && _pickedCorrect == true) {
          // Reel the caught fish up
          _hookY = max(0.12, _hookY - dt * 0.9);
          _picked!.y = _hookY;
        } else if (_picked != null) {
          _hookY = max(0, _hookY - dt * 1.4);
        }
        break;
      case RoundsGameMode.frog:
        for (final p in _targets) {
          if (_locked) break;
          p.x += p.dir * p.speed * dt;
          if (p.x < 0.15 || p.x > 0.85) {
            p.dir = -p.dir;
            p.x = p.x.clamp(0.15, 0.85);
          }
        }
        final jt = _jumpTarget;
        if (jt != null && _picked == null) {
          _jump = min(1, _jump + dt * 2.2);
          if (_jump >= 1) _resolve(jt);
        }
        break;
      case RoundsGameMode.whack:
        if (_picked != null) break;
        final correctShowing = _targets.any((t) => t.up && t.option.isCorrect);
        for (final m in _targets) {
          m.timer -= dt;
          if (m.timer > 0) continue;
          if (m.up) {
            m.up = false;
            m.timer = (0.4 + _rand.nextDouble() * 0.9) / _speedFactor;
          } else {
            // Keep the right answer coming back often so a round never feels stuck
            if (!m.option.isCorrect && !correctShowing && _rand.nextDouble() < 0.5) {
              m.timer = 0.3;
              continue;
            }
            _moveToRandomHole(m);
            m.up = true;
            m.timer = (1.6 + _rand.nextDouble() * 1.2) / _speedFactor;
          }
        }
        break;
    }
    setState(() {});
  }

  static const _holeXs = [0.18, 0.5, 0.82];
  static const _holeYs = [0.3, 0.72];

  /// Whack-a-Word: every time a mole pops up it uses a different free hole.
  void _moveToRandomHole(_Target mole) {
    bool same(_Target t, int hole) => (t.x - _holeXs[hole % 3]).abs() < 0.01 && (t.y - _holeYs[hole ~/ 3]).abs() < 0.01;
    final free = [
      for (var hole = 0; hole < 6; hole++)
        if (!same(mole, hole) && !_targets.any((t) => t != mole && t.up && same(t, hole))) hole,
    ];
    if (free.isEmpty) return;
    final hole = free[_rand.nextInt(free.length)];
    mole.x = _holeXs[hole % 3];
    mole.y = _holeYs[hole ~/ 3];
  }

  // ---------------------------------------------------------------------------
  // UI
  // ---------------------------------------------------------------------------

  ({Color top, Color bottom, String label, String hint}) get _theme => switch (widget.mode) {
    RoundsGameMode.fish => (top: const Color(0xFF0E7490), bottom: const Color(0xFF083344), label: 'Catch the right fish', hint: 'Tap a fish to cast your hook'),
    RoundsGameMode.frog => (top: const Color(0xFF15803D), bottom: const Color(0xFF14532D), label: 'Jump to the right lily pad', hint: 'Tap a lily pad to jump'),
    RoundsGameMode.whack => (top: const Color(0xFFB45309), bottom: const Color(0xFF78350F), label: 'Whack the right word', hint: 'Tap the mole holding the right answer'),
  };

  @override
  Widget build(BuildContext context) {
    final theme = _theme;
    return Scaffold(
      backgroundColor: theme.bottom,
      body: Container(
        decoration: BoxDecoration(
          gradient: LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: [theme.top, theme.bottom]),
        ),
        child: SafeArea(
          child: _rounds.isEmpty
              ? _buildEmpty()
              : Column(
                  children: [
                    _buildTopBar(),
                    _buildQuestion(theme.label),
                    Expanded(
                      child: Padding(
                        padding: const EdgeInsets.fromLTRB(12, 8, 12, 12),
                        child: ClipRRect(
                          borderRadius: BorderRadius.circular(20),
                          child: Stack(
                            children: [
                              Positioned.fill(child: _buildPlayArea()),
                              if (_state != 'playing') Positioned.fill(child: _buildResult()),
                            ],
                          ),
                        ),
                      ),
                    ),
                    Padding(
                      padding: const EdgeInsets.only(bottom: 10),
                      child: Text(theme.hint, style: TextStyle(color: Colors.white.withValues(alpha: 0.75), fontSize: 12, fontWeight: FontWeight.w600)),
                    ),
                  ],
                ),
        ),
      ),
    );
  }

  Widget _buildTopBar() {
    return Padding(
      padding: const EdgeInsets.fromLTRB(8, 6, 12, 4),
      child: Row(
        children: [
          IconButton(
            onPressed: () => Navigator.pop(context),
            icon: const Icon(Icons.arrow_back_rounded, color: Colors.white),
            tooltip: 'Back',
          ),
          Expanded(
            child: Text(
              widget.title,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.w800),
            ),
          ),
          for (var i = 0; i < 5; i++)
            Icon(i < _lives ? Icons.favorite_rounded : Icons.favorite_border_rounded, color: const Color(0xFFF87171), size: 18),
          const SizedBox(width: 8),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
            decoration: BoxDecoration(color: const Color(0xFFFBBF24), borderRadius: BorderRadius.circular(12)),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                const Icon(Icons.star_rounded, size: 16, color: Colors.black),
                const SizedBox(width: 2),
                Text('$_score', style: const TextStyle(color: Colors.black, fontWeight: FontWeight.w900, fontSize: 13)),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildQuestion(String label) {
    return Container(
      width: double.infinity,
      margin: const EdgeInsets.symmetric(horizontal: 12),
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
      decoration: BoxDecoration(
        color: Colors.black.withValues(alpha: 0.28),
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: Colors.white.withValues(alpha: 0.15)),
      ),
      child: Column(
        children: [
          Text(
            '${label.toUpperCase()}  ·  ${_roundIndex + 1}/${_rounds.length}',
            style: const TextStyle(color: Color(0xFFFBBF24), fontSize: 11, fontWeight: FontWeight.w900, letterSpacing: 0.8),
          ),
          const SizedBox(height: 4),
          Text(
            _round.question.isEmpty ? label : _round.question,
            textAlign: TextAlign.center,
            style: const TextStyle(color: Colors.white, fontSize: 17, fontWeight: FontWeight.w800, height: 1.3),
          ),
        ],
      ),
    );
  }

  Widget _buildPlayArea() {
    return LayoutBuilder(
      builder: (context, box) {
        final w = box.maxWidth;
        final h = box.maxHeight;
        return switch (widget.mode) {
          RoundsGameMode.fish => _buildFish(w, h),
          RoundsGameMode.frog => _buildFrog(w, h),
          RoundsGameMode.whack => _buildWhack(w, h),
        };
      },
    );
  }

  /// Green ring for the right answer, red for a wrong pick, and the right answer is revealed after a mistake.
  Color? _outlineOf(_Target t) {
    if (_picked == null) return null;
    if (t == _picked) return t.option.isCorrect ? const Color(0xFF22C55E) : const Color(0xFFEF4444);
    if (_pickedCorrect == false && t.option.isCorrect) return const Color(0xFF22C55E);
    return null;
  }

  Widget _label(String text, Color color, {Color? outline, double maxWidth = 130}) {
    return Container(
      constraints: BoxConstraints(maxWidth: maxWidth),
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
      decoration: BoxDecoration(
        color: color,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: outline ?? Colors.white.withValues(alpha: 0.7), width: outline != null ? 3 : 1.5),
        boxShadow: [BoxShadow(color: Colors.black.withValues(alpha: 0.25), blurRadius: 6, offset: const Offset(0, 3))],
      ),
      child: Text(
        text,
        textAlign: TextAlign.center,
        maxLines: 2,
        overflow: TextOverflow.ellipsis,
        style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 14),
      ),
    );
  }

  // ----- Fish Catcher -------------------------------------------------------

  Widget _buildFish(double w, double h) {
    const sky = 0.16;
    final boatLeft = _boatX * w;
    return Stack(
      clipBehavior: Clip.none,
      children: [
        Positioned.fill(
          child: DecoratedBox(
            decoration: BoxDecoration(
              gradient: LinearGradient(
                begin: Alignment.topCenter,
                end: Alignment.bottomCenter,
                stops: const [0, sky, sky, 1],
                colors: const [Color(0xFF7DD3FC), Color(0xFFBAE6FD), Color(0xFF0EA5E9), Color(0xFF075985)],
              ),
            ),
          ),
        ),
        const Positioned(right: 18, top: 10, child: Text('☀️', style: TextStyle(fontSize: 26))),
        // Sand and weeds
        Positioned(left: 0, right: 0, bottom: 0, height: 18, child: Container(color: const Color(0xFFD6B26E))),
        for (final x in [0.1, 0.32, 0.6, 0.86])
          Positioned(left: x * w, bottom: 10, child: const Text('🌿', style: TextStyle(fontSize: 22))),
        // Fishing line
        Positioned(
          left: boatLeft - 1,
          top: sky * h - 4,
          child: Container(width: 2, height: max(0.0, (_hookY - sky) * h + 4), color: Colors.white.withValues(alpha: 0.85)),
        ),
        if (_hookY > sky)
          Positioned(left: boatLeft - 9, top: _hookY * h - 6, child: const Icon(Icons.phishing_rounded, color: Colors.white, size: 18)),
        // Boat
        Positioned(left: boatLeft - 26, top: sky * h - 40, child: const Text('⛵', style: TextStyle(fontSize: 40))),
        // Fish
        for (final f in _targets)
          Positioned(
            left: (f.x * w - 70).clamp(0.0, max(0.0, w - 150)),
            top: f.y * h - 22,
            child: GestureDetector(
              onTap: () => _pick(f),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                textDirection: f.dir > 0 ? TextDirection.rtl : TextDirection.ltr,
                children: [
                  Transform(
                    alignment: Alignment.center,
                    transform: Matrix4.diagonal3Values(f.dir > 0 ? -1 : 1, 1, 1),
                    child: const Text('🐟', style: TextStyle(fontSize: 28)),
                  ),
                  const SizedBox(width: 2),
                  _label(f.option.text, f.color, outline: _outlineOf(f), maxWidth: 118),
                ],
              ),
            ),
          ),
      ],
    );
  }

  // ----- Frog Jump ----------------------------------------------------------

  Widget _buildFrog(double w, double h) {
    // Frog starts on the bank and jumps in an arc to the chosen pad
    const startX = 0.5, startY = 0.86;
    final jt = _jumpTarget;
    final splash = _picked != null && _pickedCorrect == false;
    double fx = startX, fy = startY;
    if (jt != null) {
      fx = startX + (jt.x - startX) * _jump;
      fy = startY + (jt.y - startY) * _jump - sin(pi * _jump) * 0.18;
    }
    return Stack(
      clipBehavior: Clip.none,
      children: [
        Positioned.fill(
          child: DecoratedBox(
            decoration: const BoxDecoration(
              gradient: LinearGradient(
                begin: Alignment.topCenter,
                end: Alignment.bottomCenter,
                colors: [Color(0xFF38BDF8), Color(0xFF0284C7)],
              ),
            ),
          ),
        ),
        // River bank where the frog waits
        Positioned(
          left: 0,
          right: 0,
          bottom: 0,
          height: h * 0.2,
          child: Container(
            decoration: const BoxDecoration(
              color: Color(0xFF65A30D),
              borderRadius: BorderRadius.vertical(top: Radius.elliptical(200, 30)),
            ),
          ),
        ),
        for (final p in _targets)
          Positioned(
            left: p.x * w - 70,
            top: p.y * h - 36,
            width: 140,
            child: GestureDetector(
              onTap: () => _pick(p),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Container(
                    width: 92,
                    height: 34,
                    decoration: BoxDecoration(
                      color: const Color(0xFF22C55E),
                      borderRadius: const BorderRadius.all(Radius.elliptical(46, 17)),
                      border: Border.all(color: _outlineOf(p) ?? const Color(0xFF15803D), width: _outlineOf(p) != null ? 4 : 2),
                    ),
                    child: const Center(child: Text('🌸', style: TextStyle(fontSize: 14))),
                  ),
                  const SizedBox(height: 4),
                  _label(p.option.text, p.color, outline: _outlineOf(p)),
                ],
              ),
            ),
          ),
        // Frog
        Positioned(
          left: fx * w - 24,
          top: fy * h - 40,
          child: AnimatedOpacity(
            opacity: splash ? 0.15 : 1,
            duration: const Duration(milliseconds: 500),
            child: Text(splash ? '💦' : '🐸', style: const TextStyle(fontSize: 42)),
          ),
        ),
      ],
    );
  }

  // ----- Whack-a-Word -------------------------------------------------------

  Widget _buildWhack(double w, double h) {
    final holeW = min(110.0, w / 3 - 12);
    return Stack(
      clipBehavior: Clip.none,
      children: [
        Positioned.fill(
          child: DecoratedBox(
            decoration: const BoxDecoration(
              gradient: LinearGradient(
                begin: Alignment.topCenter,
                end: Alignment.bottomCenter,
                colors: [Color(0xFF86EFAC), Color(0xFF4D7C0F)],
              ),
            ),
          ),
        ),
        // Empty holes
        for (var i = 0; i < 6; i++)
          Positioned(
            left: [0.18, 0.5, 0.82][i % 3] * w - holeW / 2,
            top: (i < 3 ? 0.3 : 0.72) * h + 26,
            child: Container(
              width: holeW,
              height: 26,
              decoration: BoxDecoration(
                color: const Color(0xFF3F2A14),
                borderRadius: BorderRadius.all(Radius.elliptical(holeW / 2, 13)),
              ),
            ),
          ),
        // Moles holding the answers
        for (final m in _targets)
          Positioned(
            left: m.x * w - 65,
            top: m.y * h - 62,
            width: 130,
            height: 100,
            child: ClipRect(
              child: AnimatedSlide(
                offset: Offset(0, (m.up || m == _picked) ? 0 : 1),
                duration: const Duration(milliseconds: 180),
                child: GestureDetector(
                  onTap: () => _pick(m),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      _label(m.option.text, m.color, outline: _outlineOf(m), maxWidth: 124),
                      Text(m == _picked && m.option.isCorrect ? '😵' : '🐹', style: const TextStyle(fontSize: 38)),
                    ],
                  ),
                ),
              ),
            ),
          ),
      ],
    );
  }

  // ----- Result and empty states --------------------------------------------

  Widget _buildResult() {
    final won = _state == 'won';
    final total = _rounds.length;
    return Container(
      color: Colors.black.withValues(alpha: 0.55),
      alignment: Alignment.center,
      child: Container(
        margin: const EdgeInsets.all(24),
        padding: const EdgeInsets.all(22),
        decoration: BoxDecoration(color: const Color(0xFF0F172A), borderRadius: BorderRadius.circular(22)),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(won ? '🏆' : '💔', style: const TextStyle(fontSize: 48)),
            const SizedBox(height: 8),
            Text(
              won ? 'Great job!' : 'Out of hearts',
              style: const TextStyle(color: Colors.white, fontSize: 22, fontWeight: FontWeight.w900),
            ),
            const SizedBox(height: 6),
            Text(
              '$_correctHits of $total correct  ·  $_score points',
              style: TextStyle(color: Colors.white.withValues(alpha: 0.8), fontWeight: FontWeight.w600),
            ),
            const SizedBox(height: 18),
            Wrap(
              alignment: WrapAlignment.center,
              spacing: 12,
              runSpacing: 10,
              children: [
                OutlinedButton(
                  onPressed: () => Navigator.pop(context),
                  style: OutlinedButton.styleFrom(foregroundColor: Colors.white, side: const BorderSide(color: Colors.white54)),
                  child: const Text('Back'),
                ),
                FilledButton.icon(
                  onPressed: _restart,
                  style: FilledButton.styleFrom(backgroundColor: const Color(0xFFFBBF24), foregroundColor: Colors.black),
                  icon: const Icon(Icons.replay_rounded),
                  label: const Text('Play again', style: TextStyle(fontWeight: FontWeight.w800)),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildEmpty() {
    return Column(
      children: [
        Align(
          alignment: Alignment.centerLeft,
          child: IconButton(
            onPressed: () => Navigator.pop(context),
            icon: const Icon(Icons.arrow_back_rounded, color: Colors.white),
          ),
        ),
        const Spacer(),
        const Text('🧩', style: TextStyle(fontSize: 48)),
        const SizedBox(height: 10),
        const Padding(
          padding: EdgeInsets.symmetric(horizontal: 32),
          child: Text(
            'This game has no questions yet.\nAsk your teacher to add some.',
            textAlign: TextAlign.center,
            style: TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.w700),
          ),
        ),
        const Spacer(),
      ],
    );
  }
}
