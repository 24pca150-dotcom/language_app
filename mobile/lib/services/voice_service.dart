import 'dart:async';
import 'dart:convert';

import 'package:audioplayers/audioplayers.dart';
import 'package:http/http.dart' as http;

import '../config/api_config.dart';
import 'auth_service.dart';

/// ElevenLabs child voice, through the backend's POST /api/tts (which keeps the API key
/// and caches each sentence as an MP3). When it is not available, [speak] returns false
/// and the screen uses the device voice (flutter_tts) instead.
class VoiceService {
  static final AudioPlayer _player = AudioPlayer();
  static final Map<String, String> _urlCache = {};
  static bool _unavailable = false; // server said TTS is not configured
  static int _seq = 0; // bumps on stop / new speech, so late replies are ignored

  /// Starts playing [text]. Returns true when the ElevenLabs voice is playing,
  /// false when the caller should use the device voice.
  static Future<bool> speak(String text, {String lang = 'en-US', void Function()? onComplete}) async {
    final clean = text.trim();
    if (clean.isEmpty || _unavailable) return false;

    final seq = ++_seq;
    await _player.stop();

    final url = await _fetchUrl(clean, lang);
    if (url == null || seq != _seq) return false;

    try {
      await _player.play(UrlSource(url));
    } catch (_) {
      return false;
    }
    if (seq != _seq) return true; // replaced meanwhile; nothing more to do

    if (onComplete != null) {
      unawaited(_player.onPlayerComplete.first.then((_) {
        if (seq == _seq) onComplete();
      }));
    }
    return true;
  }

  static Future<void> stop() async {
    _seq++;
    try {
      await _player.stop();
    } catch (_) {}
  }

  static Future<String?> _fetchUrl(String text, String lang) async {
    final key = '$lang|$text';
    final cached = _urlCache[key];
    if (cached != null) return cached;

    try {
      final response = await http
          .post(
            Uri.parse('${await ApiConfig.getBaseUrl()}/tts'),
            headers: ApiConfig.headers(
              token: await AuthService.getToken(),
              tenantCode: await ApiConfig.getTenantCode(),
            ),
            body: jsonEncode({'text': text, 'lang': lang}),
          )
          .timeout(const Duration(seconds: 15));

      if (response.statusCode == 503) {
        _unavailable = true; // not configured / out of credits: stop asking this session
        return null;
      }
      if (response.statusCode != 200) return null;

      final url = (jsonDecode(response.body) as Map<String, dynamic>)['url'] as String?;
      if (url != null && url.isNotEmpty) _urlCache[key] = url;
      return url;
    } catch (_) {
      return null;
    }
  }
}
