#!/usr/bin/env python3
"""Identity rules for the visible official surfaces collected after the fixture wave."""
import csv
import json
import tempfile
import unittest
from pathlib import Path

from hkjc_wave5_visible import (
    IdentityError, ParseMiss, content_url, emit_sql, parse_combo_rows, parse_conghua_text,
    parse_odds, parse_ove_database, parse_ove_record, parse_ppo, unique_fixture,
)

SCRAPED = '2026-11-10T00:00:00+00:00'


def ove_html() -> bytes:
    return '''<table><tr><td>傷患紀錄 [過去12個月] (截至 2026年11月10日 星期二)</td></tr>
<tr><td>烙印編號</td><td>馬名</td><td>日期</td><td>詳情</td><td>通過日期</td></tr>
<tr><td>D241</td><td>香港精神</td><td>19/01/2026</td><td>食慾不振</td><td>03/02/2026</td></tr>
<tr><td></td><td></td><td>11/08/2026</td><td>於季終時年屆八歲或以上</td><td>-</td></tr>
<tr><td>M222</td><td></td><td>02/10/2026</td><td>一對前腿跗關節骨及韌帶受傷</td><td>-</td></tr>
</table>'''.encode()


def record_html() -> bytes:
    return '''<a class="blueBtn1">11月11日 - 跑馬地</a>
<table class="list"><tr><td>2026年11月11日 星期三 宣佈出賽馬匹傷患紀錄</td></tr>
<tr><td></td></tr>
<tr><td>場次</td><td>馬號</td><td>馬名</td><td>烙印編號</td><td>日期</td><td>詳情</td><td>通過日期</td></tr>
<tr><td>第 1 場</td></tr>
<tr><td></td><td>1</td><td><a href="/horse?horseid=HK_2024_K308">電路一百</a></td><td>K308</td><td>01/10/2026</td><td>賽後內窺鏡檢查發現氣管內有大量血液</td><td>03/11/2026</td></tr>
<tr><td></td><td>後備 1</td><td>良駒好友</td><td>H454</td><td>11/10/2026</td><td>表現令人失望</td><td>29/10/2026</td></tr>
<tr><td></td><td></td><td></td><td></td><td>06/03/2026</td><td>接受喉部手術</td><td>-</td></tr>
</table>'''.encode()


def ppo_html() -> str:
    payload = '"dataList":' + json.dumps([{
        'name': '2026-2027',
        'enable': {'boolValue': True},
        'children': [{
            'brandNo': {'value': 'J313'}, 'hKName': {'value': ''},
            'formerName': {'value': 'Bear Champ (AUS) '}, 'notes': {'value': ''},
            'showPlayUrl': {'boolValue': False},
        }],
    }])
    return '<script>self.__next_f.push([1,' + json.dumps(payload) + '])</script>'


class Wave5Tests(unittest.TestCase):
    def test_injury_database_keeps_blank_name_and_continuation(self):
        rows = parse_ove_database(ove_html(), 'abc', SCRAPED)
        self.assertEqual(rows[0]['as_of_date'], '2026-11-10')
        self.assertEqual(rows[1]['horse_code'], 'D241')
        self.assertIsNone(rows[1]['passed_date'])
        self.assertIsNone(rows[2]['horse_name'])
        self.assertEqual(rows[2]['horse_code'], 'M222')
        self.assertEqual(rows[2]['not_race_result'], 1)

    def test_injury_database_rejects_a_wrong_weekday(self):
        raw = ove_html().replace('星期二'.encode(), '星期一'.encode())
        with self.assertRaises(IdentityError):
            parse_ove_database(raw, 'abc', SCRAPED)

    def test_declared_veterinary_rollup_keeps_reserve_and_follow_on_detail(self):
        root = Path(tempfile.mkdtemp())
        (root / 'data' / 'fixtures').mkdir(parents=True)
        with (root / 'data' / 'fixtures' / 'fixtures.csv').open('w', encoding='utf-8', newline='') as handle:
            writer = csv.DictWriter(handle, fieldnames=['date', 'venue', 'race_count'])
            writer.writeheader()
            writer.writerow({'date': '2026-11-11', 'venue': 'HV', 'race_count': '9'})
        rows = parse_ove_record(record_html(), root, 'abc', SCRAPED)
        self.assertEqual(rows[0]['venue'], 'HV')
        self.assertEqual(rows[0]['horse_code'], 'K308')
        self.assertEqual(rows[1]['is_reserve'], 1)
        self.assertEqual(rows[2]['horse_code'], 'H454')
        self.assertEqual(rows[2]['injury_date'], '2026-03-06')
        self.assertIsNone(rows[2]['passed_date'])

    def _fixture_root(self):
        root = Path(tempfile.mkdtemp())
        (root / 'data' / 'fixtures').mkdir(parents=True)
        with (root / 'data' / 'fixtures' / 'fixtures.csv').open('w', encoding='utf-8', newline='') as handle:
            writer = csv.DictWriter(handle, fieldnames=['date', 'venue', 'race_count'])
            writer.writeheader()
            writer.writerow({'date': '2026-11-11', 'venue': 'HV', 'race_count': '9'})
        return root

    def test_declared_veterinary_pass_not_required_is_no_pass_date(self):
        # 2026-11-12: HKJC printed 不適用 after a gelding operation (L244 鵲橋飛昇).
        raw = record_html().replace('<td>03/11/2026</td>'.encode(), '<td>不適用</td>'.encode())
        rows = parse_ove_record(raw, self._fixture_root(), 'abc', SCRAPED)
        self.assertIsNone(rows[0]['passed_date'])
        self.assertEqual(rows[0]['detail'], '賽後內窺鏡檢查發現氣管內有大量血液')

    def test_declared_veterinary_no_data_page_is_pending(self):
        # 2027-01-02: overecord cleared to 沒有相關資料。 between meetings.
        raw = '<html><body>沒有相關資料。</body></html>'.encode()
        self.assertIsNone(parse_ove_record(raw, self._fixture_root(), 'abc', SCRAPED))

    def test_declared_veterinary_unknown_pass_text_still_fails(self):
        raw = record_html().replace('<td>03/11/2026</td>'.encode(), '<td>待定</td>'.encode())
        with self.assertRaises(ParseMiss):
            parse_ove_record(raw, self._fixture_root(), 'abc', SCRAPED)

    def test_pre_import_former_name_is_kept_verbatim_without_a_hong_kong_result(self):
        rows = parse_ppo(ppo_html(), 'abc', SCRAPED)
        self.assertEqual(rows[0]['former_name'], 'Bear Champ (AUS)')
        self.assertIsNone(rows[0]['horse_name_ch'])
        self.assertIsNone(rows[0]['notes'])
        self.assertEqual(rows[0]['not_race_result'], 1)

    def test_odds_chart_keeps_opening_price_dash_and_a_joint_winner(self):
        payload = {'data': {'UpdateTime': '08/11/2026 18:03', 'WinnerList': [
            {'MeetingDate': '08/11/2026', 'Venue': 'ST', 'Point': 40,
             'Winner': {'Id': 'AA', 'Name': '艾兆禮', 'Code': 'AA'},
             'OddsTrend': [{'RaceNo': 0, 'Odds': 3}, {'RaceNo': 1, 'Odds': 1.4}, {'RaceNo': 2, 'Odds': -1}, None]},
            {'MeetingDate': '04/10/2026', 'Venue': 'ST', 'Point': 30,
             'Winner': {'Id': 'LFC', 'Name': '羅富全', 'Code': 'LFC'},
             'OddsTrend': [{'RaceNo': 0, 'Odds': 11}]},
            {'MeetingDate': '04/10/2026', 'Venue': 'ST', 'Point': 30,
             'Winner': {'Id': 'CCW', 'Name': '鄭俊偉', 'Code': 'CCW'},
             'OddsTrend': [{'RaceNo': 0, 'Odds': 65}]},
        ]}}
        rows = parse_odds(payload, 'tnc', 'abc', SCRAPED)
        self.assertEqual([row['odds_text'] for row in rows[:3]], ['3.00', '1.40', '-'])
        self.assertEqual(rows[0]['race_no'], 0)
        self.assertEqual(len({row['winner_code'] for row in rows if row['meeting_date'] == '2026-10-04'}), 2)
        with self.assertRaises(ParseMiss):
            broken = json.loads(json.dumps(payload))
            broken['data']['WinnerList'][0]['OddsTrend'] = [{'RaceNo': 1, 'Odds': 3}]
            parse_odds(broken, 'jkc', 'abc', SCRAPED)

    def test_combo_workbook_follows_the_fixture_race_count(self):
        header = ['馬號', '勝出率 ', '上名率 ', '勝出率 ', '上名率 ']
        rows = [
            ['騎練配對成績 (2025/26- 8/11/2026)'],
            ['', '第一場', '', '第二場'],
            header,
            ['1', '0', '0.09', '7.0000000000000007E-2', '0.34'],
            ['最後更新 : 10/11/2026 12:00'],
            ['練馬師在港初出馬成績 (2025/26 - 8/11/2026)'],
            ['場次', '馬號', '馬名', '', '進口類別', '', '練馬師', '', '勝出率', '上名率'],
            ['2', '4', '翠湖烈風', '', '自購馬', '', '呂健威', '', '0.14', '0.14'],
            ['最後更新 : 10/11/2026 12:00'],
        ]
        parsed = parse_combo_rows(rows, '2026-11-11', 'HV', 2, 'abc', SCRAPED)
        combo = [row for row in parsed if row['section'] == 'combo']
        self.assertEqual(combo[0]['win_rate'], '0.0000')
        self.assertEqual(combo[1]['win_rate'], '0.0700')
        debut = [row for row in parsed if row['section'] == 'debut'][0]
        self.assertEqual(debut['horse_name'], '翠湖烈風')
        self.assertEqual(debut['not_race_result'], 1)
        with self.assertRaises(IdentityError):
            parse_combo_rows(rows, '2026-11-11', 'HV', 9, 'abc', SCRAPED)

    def test_combo_dash_pair_means_not_in_that_race(self):
        rows = [
            ['騎練配對成績 (2025/26- 21/11/2026)'],
            ['', '第一場', '', '第二場'],
            ['馬號', '勝出率 ', '上名率 ', '勝出率 ', '上名率 '],
            ['1', '0.1', '0.3', '-', '-'],
            ['最後更新 : 21/11/2026 12:00'],
            ['練馬師在港初出馬成績 (2025/26 - 21/11/2026)'],
            ['場次', '馬號', '馬名', '', '進口類別', '', '練馬師', '', '勝出率', '上名率'],
            ['2', '4', '翠湖烈風', '', '自購馬', '', '呂健威', '', '0.14', '0.14'],
            ['最後更新 : 21/11/2026 12:00'],
        ]
        combo = [row for row in parse_combo_rows(rows, '2026-11-22', 'ST', 2, 'abc', SCRAPED) if row['section'] == 'combo']
        self.assertEqual([(row['race_no'], row['win_rate']) for row in combo], [(1, '0.1000')])
        rows[3] = ['1', '0.1', '0.3', '-', '0.2']
        with self.assertRaises(ParseMiss):
            parse_combo_rows(rows, '2026-11-22', 'ST', 2, 'abc', SCRAPED)

    def combo_with_debut(self, *debut):
        return [
            ['騎練配對成績 (2025/26- 14/11/2026)'],
            ['', '第一場', '', '第二場'],
            ['馬號', '勝出率 ', '上名率 ', '勝出率 ', '上名率 '],
            ['1', '0', '0.09', '0.07', '0.34'],
            ['最後更新 : 17/11/2026 12:00'],
            ['練馬師在港初出馬成績 (2025/26 - 14/11/2026)'],
            ['場次', '馬號', '馬名', '', '進口類別', '', '練馬師', '', '勝出率', '上名率'],
            *debut,
            ['', '', '', '', '', '', '', '', '', '最後更新 : 17/11/2026 12:00'],
        ]

    def test_reserve_debutant_keeps_its_number_and_flag(self):
        # 2026-11-18 workbook lists race 7 reserve 「R2 川河靈駒」.
        rows = self.combo_with_debut(
            ['2', '6', '獅子精神', '', '自購馬', '', '徐雨石', '', '0', '0.07'],
            ['2', 'R2', '川河靈駒', '', '自購馬', '', '方嘉柏', '', '0.1', '0.3'],
        )
        debut = [row for row in parse_combo_rows(rows, '2026-11-18', 'HV', 2, 'abc', SCRAPED) if row['section'] == 'debut']
        self.assertEqual([(row['horse_no'], row['is_reserve']) for row in debut], [(6, 0), (2, 1)])
        self.assertEqual(debut[1]['horse_name'], '川河靈駒')

    def test_official_no_debutant_notice_is_an_empty_section(self):
        # 2026-12-09 workbook: 「此賽馬日沒有初出馬」 under the debutant header.
        rows = self.combo_with_debut(['此賽馬日沒有初出馬', '', '', '', '', '', '', '', '', ''])
        parsed = parse_combo_rows(rows, '2026-11-18', 'HV', 2, 'abc', SCRAPED)
        self.assertEqual([row for row in parsed if row['section'] == 'debut'], [])
        self.assertTrue(any(row['section'] == 'combo' for row in parsed))
        with self.assertRaises(ParseMiss):
            parse_combo_rows(self.combo_with_debut(), '2026-11-18', 'HV', 2, 'abc', SCRAPED)
        with self.assertRaises(ParseMiss):
            parse_combo_rows(self.combo_with_debut(
                ['此賽馬日沒有初出馬', '', '', '', '', '', '', '', '', ''],
                ['2', '6', '獅子精神', '', '自購馬', '', '徐雨石', '', '0', '0.07'],
            ), '2026-11-18', 'HV', 2, 'abc', SCRAPED)

    def test_reserve_and_starter_sharing_a_number_fail_closed(self):
        rows = self.combo_with_debut(
            ['2', '2', '甲', '', '自購馬', '', '徐雨石', '', '0', '0'],
            ['2', 'R2', '乙', '', '自購馬', '', '方嘉柏', '', '0', '0'],
        )
        with self.assertRaises(IdentityError):
            parse_combo_rows(rows, '2026-11-18', 'HV', 2, 'abc', SCRAPED)

    def test_other_debutant_number_text_still_fails(self):
        rows = self.combo_with_debut(['2', 'S2', '乙', '', '自購馬', '', '方嘉柏', '', '0', '0'])
        with self.assertRaises(ParseMiss):
            parse_combo_rows(rows, '2026-11-18', 'HV', 2, 'abc', SCRAPED)

    def test_combo_csv_from_before_reserve_column_still_emits(self):
        root = Path(tempfile.mkdtemp())
        folder = root / 'data' / 'official_wave5'
        folder.mkdir(parents=True)
        legacy = ['meeting_date', 'venue', 'section', 'race_no', 'horse_no', 'horse_name', 'import_type', 'trainer_name',
                  'win_rate', 'place_rate', 'as_of_text', 'not_race_result', 'source_sha256', 'scraped_at']
        (folder / 'jt_combo.csv').write_text(
            ','.join(legacy) + '\n2026-11-14,ST,debut,3,6,威武凱旋,自購新馬,甘敏斯,0.0000,0.0000,x,1,abc,' + SCRAPED + '\n',
            encoding='utf-8')
        sql = emit_sql(root)
        self.assertIn('is_reserve', sql)
        self.assertIn("'debut', 3, 6, 0, '威武凱旋'", sql)

    def test_conghua_text_uses_the_heading_date_and_does_not_invent_a_brand(self):
        text = '''二〇二六年十一月十一日星期三賽事
HORSES STABLED IN CONGHUA SINCE LAST START
WEDNESDAY 11 NOVEMBER 2026 RACE MEETING
1 1 電路一百 CIRCUIT CENTURY 08/10/2026 05/11/2026
 2 猶有心得 AMO ERGO SUM 19/10/2026 05/11/2026
 Standby 1 良駒好友 JOLLY COMPANION 14/10/2026 31/10/2026
'''
        rows = parse_conghua_text(text, '2026-11-11', 'HV', 9, 'abc', SCRAPED)
        self.assertEqual(rows[1]['race_no'], 1)
        self.assertEqual(rows[1]['horse_name_en'], 'AMO ERGO SUM')
        self.assertEqual(rows[2]['is_reserve'], 1)
        self.assertNotIn('horse_code', rows[0])
        with self.assertRaises(IdentityError):
            parse_conghua_text(text, '2026-11-08', 'ST', 11, 'abc', SCRAPED)

    def test_conghua_second_stay_line_belongs_to_the_horse_above(self):
        # 2026-11-18 HV: 勁好運 and 通情達理 went to Conghua twice since their last start.
        text = '''二〇二六年十一月十八日星期三賽事
HORSES STABLED IN CONGHUA SINCE LAST START
WEDNESDAY 18 NOVEMBER 2026 RACE MEETING
4 1 勁好運 SUPER UNICORN 14/10/2026 31/10/2026
    06/11/2026 14/11/2026
 5 大文豪 CLASS 04/11/2026 12/11/2026
6 3 通情達理 PERFECT ONE 29/04/2026 30/06/2026
    03/07/2026 12/11/2026
'''
        rows = parse_conghua_text(text, '2026-11-18', 'HV', 9, 'abc', SCRAPED)
        self.assertEqual(
            [(r['race_no'], r['horse_no'], r['horse_name_ch'], r['arrived_date'], r['returned_date'], r['line_no']) for r in rows],
            [(4, 1, '勁好運', '2026-10-14', '2026-10-31', 1), (4, 1, '勁好運', '2026-11-06', '2026-11-14', 2),
             (4, 5, '大文豪', '2026-11-04', '2026-11-12', 3), (6, 3, '通情達理', '2026-04-29', '2026-06-30', 4),
             (6, 3, '通情達理', '2026-07-03', '2026-11-12', 5)],
        )

    def test_conghua_extra_stay_without_a_horse_or_out_of_order_fails(self):
        head = '''二〇二六年十一月十八日星期三賽事
HORSES STABLED IN CONGHUA SINCE LAST START
WEDNESDAY 18 NOVEMBER 2026 RACE MEETING
'''
        with self.assertRaises(IdentityError):
            parse_conghua_text(head + '    06/11/2026 14/11/2026\n', '2026-11-18', 'HV', 9, 'abc', SCRAPED)
        with self.assertRaises(IdentityError):
            parse_conghua_text(head + '4 1 勁好運 SUPER UNICORN 14/10/2026 31/10/2026\n    20/10/2026 14/11/2026\n',
                               '2026-11-18', 'HV', 9, 'abc', SCRAPED)

    def test_content_file_must_stay_on_the_official_host(self):
        flight = '"jTExcelFile":{"url":"https://example.com/file.xlsx"}'
        with self.assertRaises(IdentityError):
            content_url(flight, 'jTExcelFile', '.xlsx')

    def test_window_must_cover_one_local_fixture(self):
        root = Path(tempfile.mkdtemp())
        folder = root / 'data' / 'fixtures'
        folder.mkdir(parents=True)
        with (folder / 'fixtures.csv').open('w', encoding='utf-8', newline='') as handle:
            writer = csv.DictWriter(handle, fieldnames=['date', 'venue', 'race_count'])
            writer.writeheader()
            writer.writerow({'date': '2026-11-11', 'venue': 'HV', 'race_count': '9'})
            writer.writerow({'date': '2026-11-11', 'venue': 'ST', 'race_count': '10'})
        with self.assertRaises(IdentityError):
            unique_fixture(root, 1794285000000, 1794416400000)

    def test_sql_replaces_the_rolling_board_and_keeps_blank_names_null(self):
        root = Path(tempfile.mkdtemp())
        target = root / 'data' / 'official_wave5'
        target.mkdir(parents=True)
        header = ','.join([
            'as_of_date', 'line_no', 'horse_code', 'horse_name', 'injury_date', 'detail', 'passed_date',
            'not_race_result', 'source_sha256', 'scraped_at',
        ])
        (target / 'ove_database.csv').write_text(
            header + '\n2026-11-10,1,M222,,2026-10-02,受傷,,1,abc,2026-11-10T00:00:00+00:00\n',
            encoding='utf-8',
        )
        sql = emit_sql(root)
        self.assertIn('DELETE FROM official_ove_database;', sql)
        self.assertIn('NULL', sql)
        self.assertNotIn("'M222','',", sql)


if __name__ == '__main__':
    unittest.main()


class UnpaddedStampTest(unittest.TestCase):
    def test_single_digit_day_month_is_normalised(self):
        from hkjc_wave5_visible import updated_stamp, dmy
        self.assertEqual(updated_stamp('最後更新 : 7/12/2026 18:00'), '07/12/2026 18:00')
        self.assertEqual(updated_stamp('最後更新 : 07/12/2026 18:00'), '07/12/2026 18:00')
        self.assertEqual(dmy('7/1/2026', 'x'), '2026-01-07')

    def test_impossible_stamp_still_fails_closed(self):
        from hkjc_wave5_visible import updated_stamp, ParseMiss
        for bad in ('最後更新 : 32/12/2026 18:00', '最後更新 : 7/12/2026 25:00', '最後更新 : 7-12-2026'):
            with self.assertRaises(ParseMiss):
                updated_stamp(bad)

