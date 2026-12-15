/**
 * 一年。
 *
 * 只做一年级这一整年，起于腊月，收于腊月。为了在 14 分钟一天里跑得完，
 * 一年压成五章、每章 14 天（共 70 天）：腊月年关 → 春 → 夏 → 秋 → 冬。
 * 日子不是任务清单，每天只在醒来时给一句旁白，剩下的交给玩家自己过。
 */

export type Season = 'winter' | 'spring' | 'summer' | 'autumn'

export interface Chapter {
  id: string
  /** HUD 上显示的两个字 */
  name: string
  season: Season
  /** 一章分成两个月，前 7 天 / 后 7 天 */
  months: [string, string]
}

export const CHAPTER_DAYS = 14

export const CHAPTERS: Chapter[] = [
  { id: 'lazha', name: '腊月', season: 'winter', months: ['腊月', '正月'] },
  { id: 'spring', name: '春', season: 'spring', months: ['二月', '三月'] },
  { id: 'summer', name: '夏', season: 'summer', months: ['六月', '七月'] },
  { id: 'autumn', name: '秋', season: 'autumn', months: ['八月', '九月'] },
  { id: 'winter', name: '冬', season: 'winter', months: ['十月', '十一月'] },
]

export const YEAR_DAYS = CHAPTERS.length * CHAPTER_DAYS

const CN_DIGIT = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十']

function dayName(n: number): string {
  if (n <= 10) return n === 10 ? '初十' : `初${CN_DIGIT[n]}`
  if (n < 20) return `十${CN_DIGIT[n - 10]}`
  if (n === 20) return '二十'
  if (n < 30) return `廿${CN_DIGIT[n - 20]}`
  return '三十'
}

export interface CalendarDate {
  day: number
  chapterIndex: number
  chapter: Chapter
  dayInChapter: number
  month: string
  dayOfMonth: number
  /** 腊月初三 */
  label: string
  season: Season
}

export function calendarOf(day: number): CalendarDate {
  const d = Math.max(1, Math.min(YEAR_DAYS, Math.floor(day)))
  const chapterIndex = Math.min(CHAPTERS.length - 1, Math.floor((d - 1) / CHAPTER_DAYS))
  const chapter = CHAPTERS[chapterIndex]
  const dayInChapter = ((d - 1) % CHAPTER_DAYS) + 1

  let month = chapter.months[dayInChapter <= 7 ? 0 : 1]
  let dayOfMonth = dayInChapter <= 7 ? dayInChapter : dayInChapter - 7

  // 冬天的最后一天正好又回到腊月初一：一年闭合
  if (chapter.id === 'winter' && dayInChapter === CHAPTER_DAYS) {
    month = '腊月'
    dayOfMonth = 1
  }

  return {
    day: d,
    chapterIndex,
    chapter,
    dayInChapter,
    month,
    dayOfMonth,
    label: `${month}${dayName(dayOfMonth)}`,
    season: chapter.season,
  }
}

export function seasonOfDay(day: number): Season {
  return calendarOf(day).season
}

export interface DayEvent {
  /** 醒来时的一句旁白 */
  text: string
  mood?: number
  money?: number
}

/**
 * 每一天一句话。情绪浓度按 GDD 的波浪线走：
 * 除夕最高，初六最低，夏秋日常偏暖，年底收在安静上。
 */
const DAY_EVENTS: Record<string, DayEvent> = {
  // ---- 腊月·年关 ----
  'lazha-1': { text: '奶奶开始扫房，灰从房梁上落下来，呛得人直躲。', mood: 2 },
  'lazha-2': { text: '蒸了一锅馒头，你偷拿一个，烫得在两手之间倒。', mood: 3 },
  'lazha-3': { text: '爷爷去赶年集，回来时自行车后座绑着一块肉。', mood: 4 },
  'lazha-4': { text: '母亲打电话来，说买到票了。奶奶把这话跟谁都说了一遍。', mood: 7 },
  'lazha-5': { text: '炸丸子。油锅边上最暖和，你守着不走。', mood: 4 },
  'lazha-6': { text: '你把新衣服试了三遍，又叠好放回柜子里。', mood: 4 },
  'lazha-7': { text: '除夕。屋里有四个人的声音，饺子馅里包了一枚硬币。', mood: 12, money: 2 },
  'lazha-8': { text: '正月初一。磕头，压岁钱，崭新的票子。父亲把你举起来又放下。', mood: 12, money: 10 },
  'lazha-9': { text: '去二婶家走亲戚，兜里揣着糖，舍不得吃。', mood: 5 },
  'lazha-10': { text: '父亲修好了那台收音机，屋里又有声音了。', mood: 6 },
  'lazha-11': { text: '母亲烧了水给你洗澡，换上干净衣裳。', mood: 5 },
  'lazha-12': { text: '母亲开始叠衣服。父亲在院里打电话，问长途车几点。', mood: -5 },
  'lazha-13': { text: '天没亮，有雾。门轴响了一声，你站在门后没出声。', mood: -12 },
  'lazha-14': { text: '院子空了一半。奶奶煮了荷包蛋，说，吃吧。', mood: 2 },

  // ---- 春 ----
  'spring-1': { text: '开学了。书包里还有去年的铅笔头，老师用教鞭敲了敲桌子。', mood: 1 },
  'spring-2': { text: '麦子返青，爷爷带你去地里看墒情，蹲下捏了一把土。', mood: 4 },
  'spring-3': { text: '浇地。水顺着垄沟跑，你跟着水头跑，鞋全湿了。', mood: 5 },
  'spring-4': { text: '风大，放风筝。线轴在手里嗡嗡响，放到看不见为止。', mood: 8 },
  'spring-5': { text: '挖荠菜，回来包饺子，你负责洗，洗了三遍还有土。', mood: 4 },
  'spring-6': { text: '蒸榆钱饭，拌上蒜，甜丝丝的。', mood: 5 },
  'spring-7': { text: '清明，去坟地上坟。杨树林里很静，风把纸灰吹起来。', mood: -2 },
  'spring-8': { text: '燕子回来了，在屋檐下衔泥，来来回回一整天。', mood: 4 },
  'spring-9': { text: '槐花开了，撸一把塞嘴里，甜。', mood: 5 },
  'spring-10': { text: '打柳笛，削了半天吹不响，嘴唇都酸了。', mood: 2 },
  'spring-11': { text: '下雨，屋里听雨，翻了一下午小人书。', mood: 4 },
  'spring-12': { text: '母亲寄来一个包裹，里面有一双球鞋，鞋底是白的。', mood: 9 },
  'spring-13': { text: '村里大喇叭喊开会，你在墙根下听，什么也没听懂。', mood: 1 },
  'spring-14': { text: '麦子抽穗了，风一过，像水一样往一边倒。', mood: 3 },

  // ---- 夏·麦假与暑假 ----
  'summer-1': { text: '麦假。天刚亮就下地拾麦穗，麦芒扎手，一天拾一小捆。', mood: 2, money: 0.2 },
  'summer-2': { text: '看场。麦子摊在场院上，你拿木锨翻，翻着翻着就躺下了。', mood: 4 },
  'summer-3': { text: '晒麦子，光脚踩上去烫，鸡在旁边偷吃。', mood: 5 },
  'summer-4': { text: '在麦秸垛上打滚，麦芒钻进领子，回家让奶奶挑。', mood: 8 },
  'summer-5': { text: '烧麦穗，搓出麦粒吃，嘴一圈全黑了。', mood: 8 },
  'summer-6': { text: '下了一场急雨，全家抢收麦子，淋得透湿。', mood: -2 },
  'summer-7': { text: '麦子入囤。奶奶蒸了白面馒头，说今年收成不赖。', mood: 7 },
  'summer-8': { text: '钻玉米地，叶子划胳膊，出来一身汗，什么也没逮着。', mood: 5 },
  'summer-9': { text: '逮蚂蚱，用狗尾巴草串成一串，拎回家喂鸡。', mood: 5, money: 0.1 },
  'summer-10': { text: '粘知了。面筋缠在竿头，一举一个，叫起来吵死人。', mood: 6 },
  'summer-11': { text: '去水坑游泳，被二婶看见，回家挨了一顿说。', mood: 3 },
  'summer-12': { text: '井水镇西瓜，切开是凉的，一口气吃了三块。', mood: 9 },
  'summer-13': { text: '房顶上铺席子睡觉，星星压得很低，奶奶在下面喊你下来。', mood: 10 },
  'summer-14': { text: '雷雨。屋里潮，炕席黏人，爷爷把窗户关上了一条缝。', mood: -1 },

  // ---- 秋 ----
  'autumn-1': { text: '开学了。新课本有油墨味，你翻了一遍又一遍。', mood: 3 },
  'autumn-2': { text: '掰棒子。叶子拉脸，手上全是口子，掰到天黑。', mood: 1 },
  'autumn-3': { text: '剥玉米，一家人坐到半夜，院里一堆金黄。', mood: 3 },
  'autumn-4': { text: '晒玉米，摊了满满一院子，鸡来偷吃，你负责撵。', mood: 4 },
  'autumn-5': { text: '挂玉米，一串串挂在檐下，看着就踏实。', mood: 4 },
  'autumn-6': { text: '砍秸秆，地里腾出空来，远远能看见村口的树。', mood: 2 },
  'autumn-7': { text: '刨红薯，最大的那个像个小枕头，奶奶说留着烤。', mood: 5 },
  'autumn-8': { text: '打枣。一竿子下去，红的一片，捡了满满一兜。', mood: 8, money: 0.5 },
  'autumn-9': { text: '摘柿子，涩的埋进麦糠里，等它自己软。', mood: 4 },
  'autumn-10': { text: '教师节，你给老师送了一张自己画的画，她贴在了墙上。', mood: 4 },
  'autumn-11': { text: '中秋节，月饼切成小块，一人一块，你的是带蛋黄的。', mood: 7 },
  'autumn-12': { text: '种冬麦。爷爷扶耧，你在后面撒种，风把麦种吹跑了一些。', mood: 3 },
  'autumn-13': { text: '爷爷劈柴，劈一垛要歇三次。他放下斧头，抽了根烟。', mood: -7 },
  'autumn-14': { text: '雁往南飞。奶奶说，该添衣裳了。', mood: 0 },

  // ---- 冬 ----
  'winter-1': { text: '储大白菜，几百斤，码在墙根下，盖上旧棉被。', mood: 2 },
  'winter-2': { text: '腌咸菜。缸里压上一块青石，奶奶说压不实就坏。', mood: 2 },
  'winter-3': { text: '窗户糊塑料布，风一吹哗哗响，像有人在窗外头。', mood: 1 },
  'winter-4': { text: '生炉子。第一炉烟呛得人直咳嗽，屋里慢慢暖起来。', mood: 3 },
  'winter-5': { text: '水坑结冰了，你下去试了试，能站人。', mood: 6 },
  'winter-6': { text: '自制冰车，爷爷找了块木板和两根铁条，钉了一下午。', mood: 8 },
  'winter-7': { text: '下雪了。院子里白了一层，鸡踩出一路爪印。', mood: 8 },
  'winter-8': { text: '打雪仗，手冻得通红，回屋烤火，疼得直甩。', mood: 7 },
  'winter-9': { text: '杀年猪。院里热气腾腾，你不敢看，又忍不住看。', mood: 3 },
  'winter-10': { text: '蒸馒头、炸丸子，灶房一天没断火，窗户上全是水汽。', mood: 5 },
  'winter-11': { text: '赶年集。人挤人，糖葫芦举得老高，怕碰着别人的头。', mood: 8, money: 1 },
  'winter-12': { text: '父亲打电话说，今年活多，可能晚回来几天。奶奶说，晚就晚吧。', mood: -6 },
  'winter-13': { text: '又到腊月了。你在日历上划掉最后一格。', mood: 3 },
  'winter-14': { text: '一年过去了。院子还是这个院子，屋檐下多了几道雨痕。', mood: 6 },
}

export function dayEvent(day: number): DayEvent | null {
  const d = calendarOf(day)
  return DAY_EVENTS[`${d.chapter.id}-${d.dayInChapter}`] ?? null
}

/** 四季调色。院子里的草、田里的庄稼、土和雾都跟着换。 */
export interface SeasonTint {
  grass: number
  grass2: number
  vine: number
  straw: number
  flower: number
  flowerYellow: number
  wheat: number
  corn: number
  grove: number
  dirt: number
  fog: number
  hemiSky: number
  hemiGround: number
  exposure: number
}

export const SEASON_TINT: Record<Season, SeasonTint> = {
  winter: {
    grass: 0x8b7d55,
    grass2: 0x9b8c60,
    vine: 0x6d6043,
    straw: 0xb7a06b,
    flower: 0xd8d2c4,
    flowerYellow: 0xc9b05a,
    wheat: 0x948c60,
    corn: 0x7d7658,
    grove: 0x6a6350,
    dirt: 0xd7d2c8,
    fog: 0xd2d5d4,
    hemiSky: 0xd6dee2,
    hemiGround: 0xa89b85,
    exposure: 0.98,
  },
  spring: {
    grass: 0x6f9a45,
    grass2: 0x87ab50,
    vine: 0x5e8639,
    straw: 0xc8b477,
    flower: 0xe8e2d2,
    flowerYellow: 0xe8c14a,
    wheat: 0x7fa04c,
    corn: 0x6f8f3f,
    grove: 0x5c7a42,
    dirt: 0xe2d7bf,
    fog: 0xdfe0cd,
    hemiSky: 0xcfe4f2,
    hemiGround: 0xb8a688,
    exposure: 1.06,
  },
  summer: {
    grass: 0x4f7d34,
    grass2: 0x669041,
    vine: 0x46702f,
    straw: 0xd0b878,
    flower: 0xe8e0d0,
    flowerYellow: 0xe8c14a,
    wheat: 0xd0b25e,
    corn: 0x4e7a33,
    grove: 0x3f6230,
    dirt: 0xe8dabb,
    fog: 0xe8e2c8,
    hemiSky: 0xcfe4f2,
    hemiGround: 0xb8a688,
    exposure: 1.12,
  },
  autumn: {
    grass: 0x8e8340,
    grass2: 0xa89a4e,
    vine: 0x8a6a2f,
    straw: 0xc9a35c,
    flower: 0xe0d6bc,
    flowerYellow: 0xd9a83f,
    wheat: 0xb9a05e,
    corn: 0xb08b3c,
    grove: 0x8a7440,
    dirt: 0xdccbb0,
    fog: 0xe6d9bd,
    hemiSky: 0xd8e2ec,
    hemiGround: 0xb09c7c,
    exposure: 1.05,
  },
}
