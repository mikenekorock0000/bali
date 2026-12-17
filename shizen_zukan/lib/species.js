'use strict';
// 生き物データ。実在の日本の動植物。
// kind: 食物連鎖上の区分 / eats: 食べる kind / habitats: 生息環境 / active: day|night|both
// seasons: 活動する季節 / rarity: 1(身近)〜5(伝説級) / img: 写真やドット絵を使うときのパス(未指定なら emoji)
const ALL = ['spring', 'summer', 'autumn', 'winter'];
const S = (id, name, emoji, kind, eats, habitats, active, seasons, rarity, note) =>
  ({ id, name, emoji, kind, eats, habitats, active, seasons, rarity, note, img: null });

const species = [
  // 植物
  S('tanpopo', 'タンポポ', '🌼', '植物', [], ['field', 'city'], 'day', ['spring', 'summer'], 1, '道端や空き地で一番早く春を告げる。'),
  S('susuki', 'ススキ', '🌾', '植物', [], ['field', 'mountain'], 'both', ['autumn', 'winter'], 1, '秋の野原を銀色に染める。'),
  S('donguri', 'コナラのドングリ', '🌰', '植物', [], ['forest'], 'both', ['autumn'], 1, '森の動物たちの大事な食料。'),
  S('sakura', 'ヤマザクラ', '🌸', '植物', [], ['forest', 'mountain'], 'day', ['spring'], 2, '日本の山に自生する桜。'),
  S('kokemoss', 'ハイゴケ', '🌿', '植物', [], ['forest', 'river', 'city'], 'both', ALL, 1, '湿った石や木の根もとに広がる。'),
  S('clover', 'シロツメクサ', '🍀', '植物', [], ['city', 'field'], 'day', ['spring', 'summer', 'autumn'], 1, '公園の芝生にいつもある。'),
  S('benitengu', 'ベニテングタケ', '🍄', '植物', [], ['forest', 'mountain'], 'both', ['autumn'], 3, '赤い傘に白い斑点。毒キノコ。'),
  S('hasu', 'ハス', '🪷', '植物', [], ['river'], 'day', ['summer'], 3, '池や沼に咲く夏の花。'),
  S('hamanasu', 'ハマナス', '🌹', '植物', [], ['coast'], 'day', ['summer'], 3, '北国の海辺に咲くバラの仲間。'),
  S('komakusa', 'コマクサ', '💮', '植物', [], ['mountain'], 'day', ['summer'], 4, '高山の砂礫地に咲く「高山植物の女王」。'),
  // 虫
  S('monshiro', 'モンシロチョウ', '🦋', '虫', ['植物'], ['field', 'city'], 'day', ['spring', 'summer', 'autumn'], 1, 'キャベツ畑にひらひら。'),
  S('mitsubachi', 'ニホンミツバチ', '🐝', '虫', ['植物'], ['field', 'city', 'forest'], 'day', ['spring', 'summer', 'autumn'], 2, '在来の小柄なミツバチ。'),
  S('ari', 'クロオオアリ', '🐜', '虫', ['植物'], ['city', 'field', 'forest'], 'day', ['spring', 'summer', 'autumn'], 1, '列をなして餌を運ぶ。'),
  S('mimizu', 'フトミミズ', '🪱', '虫', ['植物'], ['field', 'city', 'forest'], 'night', ALL, 1, '土を耕す名脇役。'),
  S('kabuto', 'カブトムシ', '🪲', '虫', ['植物'], ['forest'], 'night', ['summer'], 2, 'クヌギの樹液に集まる夏の王様。'),
  S('cricket', 'エンマコオロギ', '🦗', '虫', ['植物'], ['field', 'city'], 'night', ['autumn'], 1, '秋の夜に鳴く。'),
  S('akiakane', 'アキアカネ', '🪰', '虫', ['虫'], ['field', 'river'], 'day', ['autumn'], 2, '秋に赤く色づくトンボ。小さな虫を捕まえる。'),
  S('hotaru', 'ゲンジボタル', '✨', '虫', ['貝'], ['river'], 'night', ['summer'], 4, 'きれいな川で光る。幼虫はカワニナを食べる。'),
  // 貝・甲殻類
  S('katatsumuri', 'ミスジマイマイ', '🐌', '貝', ['植物'], ['forest', 'field', 'city'], 'night', ['spring', 'summer', 'autumn'], 1, '雨上がりに現れる。'),
  S('kawanina', 'カワニナ', '🐚', '貝', ['植物'], ['river', 'field'], 'both', ALL, 1, 'ホタルの幼虫の餌になる巻貝。'),
  S('oshidori', 'オシドリ', '🦆', '鳥', ['植物', '虫'], ['river', 'forest'], 'day', ['autumn', 'winter'], 3, '冬の池で仲良く泳ぐ。'),
  S('numaebi', 'ヌマエビ', '🦐', '貝', ['植物'], ['river', 'field'], 'night', ALL, 1, '水草のあいだで藻を食べる。'),
  S('ugui', 'ウグイ', '🐟', '魚', ['虫', '貝'], ['river'], 'both', ALL, 1, '冬でも川にいる在来の魚。'),
  S('asari', 'アサリ', '🦪', '貝', ['植物'], ['coast'], 'both', ALL, 1, '干潟の砂の中にいる。'),
  S('hitode', 'マヒトデ', '⭐', '貝', ['貝'], ['coast'], 'both', ALL, 2, '二枚貝を食べる海の掃除屋。'),
  S('wakame', 'ワカメ', '🌱', '植物', [], ['coast'], 'both', ['winter', 'spring', 'autumn'], 1, '冬から春の海で育つ海藻。'),
  S('kurodai', 'クロダイ', '🐡', '魚', ['貝', '虫'], ['coast', 'river'], 'both', ALL, 2, '貝やカニを砕いて食べる。'),
  S('sawagani', 'サワガニ', '🦀', '貝', ['植物', '虫'], ['river', 'forest'], 'night', ['spring', 'summer', 'autumn'], 2, '澄んだ沢にすむ日本固有の淡水ガニ。'),
  S('yadokari', 'ヤドカリ', '🐚', '貝', ['植物'], ['coast'], 'both', ['spring', 'summer', 'autumn'], 1, '潮だまりの住人。'),
  S('kurage', 'ミズクラゲ', '🪼', '貝', ['植物'], ['coast'], 'day', ['summer', 'autumn'], 2, '夏の港でゆらゆら。'),
  // 魚・両生・爬虫
  S('medaka', 'ミナミメダカ', '🐟', '魚', ['虫'], ['river', 'field'], 'day', ['spring', 'summer', 'autumn'], 2, '田んぼや小川に群れる絶滅危惧種。'),
  S('ayu', 'アユ', '🐠', '魚', ['植物'], ['river'], 'day', ['summer', 'autumn'], 3, '石のコケを食べる清流の魚。'),
  S('iwana', 'イワナ', '🎣', '魚', ['虫', '魚'], ['mountain', 'river'], 'both', ['spring', 'summer', 'autumn'], 4, '源流域の冷たい水にすむ。'),
  S('amagaeru', 'ニホンアマガエル', '🐸', '両生', ['虫'], ['field', 'forest', 'city'], 'night', ['spring', 'summer', 'autumn'], 1, '雨を告げる緑のカエル。'),
  S('aodaisho', 'アオダイショウ', '🐍', '爬虫', ['両生', '獣', '鳥'], ['field', 'forest', 'city'], 'day', ['spring', 'summer', 'autumn'], 3, '日本最大級の無毒のヘビ。'),
  S('umigame', 'アカウミガメ', '🐢', '爬虫', ['貝', '魚'], ['coast'], 'night', ['summer'], 5, '砂浜で産卵する。'),
  // 鳥
  S('suzume', 'スズメ', '🐦', '鳥', ['虫', '植物'], ['city', 'field'], 'day', ALL, 1, '一番身近な野鳥。'),
  S('karasu', 'ハシブトガラス', '🐦‍⬛', '鳥', ['虫', '獣', '植物', '両生'], ['city', 'forest', 'coast'], 'day', ALL, 1, '都市で暮らす賢い鳥。'),
  S('kawasemi', 'カワセミ', '🪽', '鳥', ['魚'], ['river'], 'day', ALL, 4, '青い宝石。水に飛び込んで魚を捕る。'),
  S('kamome', 'ウミネコ', '🕊️', '鳥', ['魚', '貝'], ['coast'], 'day', ALL, 1, 'ニャーと鳴くカモメの仲間。'),
  S('fukuro', 'フクロウ', '🦉', '鳥', ['獣', '両生', '虫'], ['forest', 'mountain'], 'night', ALL, 4, '音もなく飛ぶ森の夜の狩人。'),
  S('inuwashi', 'イヌワシ', '🦅', '鳥', ['獣', '鳥', '爬虫'], ['mountain'], 'day', ALL, 5, '山岳の頂点捕食者。'),
  // 獣
  S('risu', 'ニホンリス', '🐿️', '獣', ['植物'], ['forest'], 'day', ALL, 3, '日本固有種。ドングリを貯める。'),
  S('nezumi', 'アカネズミ', '🐁', '獣', ['植物', '虫'], ['forest', 'field'], 'night', ALL, 1, '野山にすむ小さなネズミ。'),
  S('tanuki', 'ホンドタヌキ', '🦝', '獣', ['植物', '虫', '両生', '魚'], ['forest', 'city', 'field'], 'night', ALL, 2, '街の緑地にもいる。'),
  S('kitsune', 'ホンドキツネ', '🦊', '獣', ['獣', '虫', '両生'], ['field', 'forest', 'mountain'], 'night', ALL, 3, '野原でネズミを狙う。'),
  S('saru', 'ニホンザル', '🐒', '獣', ['植物', '虫'], ['mountain', 'forest'], 'day', ALL, 3, '世界でいちばん北にすむサル。'),
  S('kamoshika', 'ニホンカモシカ', '🐐', '獣', ['植物'], ['mountain'], 'day', ALL, 4, '特別天然記念物。'),
  S('tsukinowa', 'ツキノワグマ', '🐻', '獣', ['植物', '虫', '魚', '獣'], ['mountain', 'forest'], 'both', ['spring', 'summer', 'autumn'], 5, '本州の山の頂点。冬は眠る。'),
];

const byId = Object.fromEntries(species.map((s) => [s.id, s]));
const HABITATS = {
  forest: '森', river: '川・池', coast: '海辺', field: '田畑・野原', city: '街', mountain: '山',
};

module.exports = { species, byId, HABITATS, SEASONS: ALL };
