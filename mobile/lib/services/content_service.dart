import 'dart:convert';

import 'package:http/http.dart' as http;

import '../config/api_config.dart';
import 'auth_service.dart';

class ContentBlock {
  final String type;
  final Map<String, dynamic> data;
  /// Text alignment set in the admin editor toolbar: left, center, right or justify.
  final String alignment;

  ContentBlock({required this.type, required this.data, this.alignment = 'left'});

  factory ContentBlock.fromJson(Map<String, dynamic> json) {
    Map<String, dynamic> blockData = {};
    if (json['data'] is Map) {
      blockData = Map<String, dynamic>.from(json['data'] as Map);
    }
    final tunes = json['tunes'];
    final align = tunes is Map && tunes['alignment'] is Map ? tunes['alignment']['alignment'] : null;
    return ContentBlock(
      type: json['type'] ?? 'paragraph',
      data: blockData,
      alignment: align is String ? align : 'left',
    );
  }
}

class ChapterContentItem {
  final int id;
  final String name;
  final String title;
  final List<ContentBlock> blocks;
  final List<List<String>> tableData;

  ChapterContentItem({
    required this.id,
    required this.name,
    required this.title,
    required this.blocks,
    this.tableData = const [],
  });

  factory ChapterContentItem.fromJson(Map<String, dynamic> json) {
    List<ContentBlock> parsedBlocks = [];
    List<List<String>> parsedTable = [];

    final rawText = json['text_content'];
    if (rawText != null) {
      try {
        final decoded = rawText is String ? jsonDecode(rawText) : rawText;
        if (decoded is Map && decoded['blocks'] is List) {
          for (var b in decoded['blocks']) {
            if (b is Map) {
              final block = ContentBlock.fromJson(Map<String, dynamic>.from(b));
              parsedBlocks.add(block);
              if (block.type == 'table' && block.data['content'] is List) {
                for (var row in block.data['content']) {
                  if (row is List) {
                    parsedTable.add(row.map((e) => e.toString()).toList());
                  }
                }
              }
            }
          }
        }
      } catch (_) {}
    }

    return ChapterContentItem(
      id: json['id'] is int ? json['id'] as int : int.tryParse('${json['id']}') ?? 0,
      name: json['name']?.toString() ?? '',
      title: json['title']?.toString() ?? json['name']?.toString() ?? '',
      blocks: parsedBlocks,
      tableData: parsedTable,
    );
  }
}

class ContentService {
  /// Contents of the chapter this user already finished on any device.
  static Future<Set<int>> getCompletedContentIds(int chapterId) async {
    final token = await AuthService.getToken();
    final tenantCode = await ApiConfig.getTenantCode();
    final baseUrl = await ApiConfig.getBaseUrl();

    try {
      final res = await http
          .get(
            Uri.parse('$baseUrl/chapters/$chapterId/progress'),
            headers: ApiConfig.headers(token: token, tenantCode: tenantCode),
          )
          .timeout(const Duration(seconds: 8));

      if (res.statusCode == 200) {
        final ids = jsonDecode(res.body)['completed_content_ids'];
        if (ids is List) {
          return ids.whereType<int>().toSet();
        }
      }
    } catch (_) {}

    return {};
  }

  static Future<List<ChapterContentItem>> getChapterContents(
    int chapterId,
  ) async {
    final token = await AuthService.getToken();
    final tenantCode = await ApiConfig.getTenantCode();
    final baseUrl = await ApiConfig.getBaseUrl();

    try {
      final res = await http
          .get(
            Uri.parse('$baseUrl/chapters/$chapterId'),
            headers: ApiConfig.headers(token: token, tenantCode: tenantCode),
          )
          .timeout(const Duration(seconds: 8));

      if (res.statusCode == 200) {
        final data = jsonDecode(res.body);
        if (data is Map) {
          final contentsList = [...(data['contents'] as List<dynamic>?) ?? []];
          // Same order as the web lesson player
          num sortOrder(dynamic c) => c is Map ? num.tryParse('${c['sort_order']}') ?? 0 : 0;
          contentsList.sort((a, b) => sortOrder(a).compareTo(sortOrder(b)));
          final items = <ChapterContentItem>[];
          for (var c in contentsList) {
            if (c is Map) {
              final map = Map<String, dynamic>.from(c);
              if (map['is_active'] != false && map['is_active'] != 0) {
                items.add(ChapterContentItem.fromJson(map));
              }
            }
          }
          return items;
        }
      }
    } catch (_) {}

    return [];
  }
}
