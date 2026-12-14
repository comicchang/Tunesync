/**
 * Fast, offline lead-vocal gender / timbre classifier for Intro Quiz distractor matching.
 *
 * Prevents "guess the artist" rounds from leaking the answer via an obvious 3-male + 1-female
 * (or 3-female + 1-male) giveaway when the listener hears the lead vocal.
 */

export type ArtistVocalGender = 'female' | 'male' | 'mixed' | 'unknown';

const FEMALE_VOCAL_ARTISTS: readonly string[] = [
  // Mandopop / Cantopop / Taiwanese / Chinese Folk & Indie solo female vocalists
  '田馥甄', 'hebe', 'hebe tien',
  '梁静茹', '梁靜茹', 'fish leong',
  '孙燕姿', '孫燕姿', 'stefanie sun',
  '蔡依林', 'jolin tsai', 'jolin',
  '张惠妹', '張惠妹', 'amei', 'a-mei', '阿密特', 'amit',
  '邓紫棋', '鄧紫棋', 'g.e.m.', 'gem', 'g.e.m. 邓紫棋', 'g.e.m. 鄧紫棋', 'g.e.m.邓紫棋',
  '王菲', 'faye wong',
  '莫文蔚', 'karen mok',
  '郁可唯', '鬱可唯', 'yisa yu', 'yisa',
  '容祖儿', '容祖兒', 'joey yung',
  '杨丞琳', '楊丞琳', 'rainie yang',
  '萧亚轩', '蕭亞軒', 'elva hsiao',
  '刘若英', '劉若英', 'rene liu',
  '戴佩妮', 'penny tai',
  '陈绮贞', '陳綺貞', 'cheer chen',
  '徐佳莹', '徐佳瑩', 'lala hsu', 'lala',
  '蔡健雅', 'tanya chua',
  'a-lin', '黄丽玲', '黃麗玲', 'alin',
  '范玮琪', '范瑋琪', 'christine fan', 'fanfan',
  '张韶涵', '張韶涵', 'angela chang',
  '王心凌', 'cyndi wang',
  '郭静', '郭靜', 'claire kuo',
  '郭采洁', '郭采潔', 'amber kuo',
  '陈粒', '陳粒',
  '任然',
  '庄心妍', '莊心妍', 'ada zhuang',
  '曲婉婷', 'wanting', 'wanting qu',
  '袁娅维', '袁婭維', 'tia ray', 'tia',
  '谭维维', '譚維維', 'sitar tan',
  '张碧晨', '張碧晨', 'diamond zhang',
  '单依纯', '單依純',
  '程响', '程響',
  '阿肆',
  '谢春花', '謝春花',
  '花粥',
  '周笔畅', '周筆暢', 'bibi zhou',
  '李宇春', 'chris lee',
  '张靓颖', '張靚穎', 'jane zhang',
  '那英',
  '韩红', '韓紅',
  '彭佳慧', 'julia peng',
  '顺子', '順子', 'shunza',
  '辛晓琪', '辛曉琪', 'winnie hsin',
  '许茹芸', '許茹芸', 'valen hsu',
  '林忆莲', '林憶蓮', 'sandy lam',
  '梅艳芳', '梅艷芳', 'anita mui',
  '郑秀文', '鄭秀文', 'sammi cheng',
  '杨千嬅', '楊千嬅', 'miriam yeung',
  '谢安琪', '謝安琪', 'kay tse',
  '卫兰', '衛蘭', 'janice vidal',
  '泳儿', '泳兒', 'vincy chan',
  '邓丽君', '鄧麗君', 'teresa teng',
  '蔡琴',
  '齐豫', '齊豫', 'chyi yu',
  '苏芮', '蘇芮', 'julie sue',
  '孟庭苇', '孟庭葦',
  '卓依婷',
  '金莎', 'kym',
  '弦子',
  '丁当', '丁噹', 'della',
  '温岚', '溫嵐', 'landy wen',
  '梁咏琪', '梁詠琪', 'gigi leung',
  '范晓萱', '范曉萱', 'mavis fan',
  '魏如萱', 'waa wei',
  '孙盛希', '孫盛希', 'shi shi',
  '9m88',
  '岑宁儿', '岑寧兒', 'yoyo sham',
  '艾怡良', 'eve ai',
  '葛仲珊', 'miss ko',
  '郑宜农', '鄭宜農', 'enno cheng',
  '白安', 'ann',
  '李佳薇', 'jess lee',
  '曾沛慈', 'pets tseng',
  '陈芳语', '陳芳語', 'kimberley chen', 'kimberley',
  '蔡恩雨', 'priscilla abby',
  '黄霄雲', '黄霄云', '黃霄雲', '黃霄云',
  '希林娜依·高', '希林娜依高', 'curley g',
  '刘惜君', '劉惜君', 'sara liu',
  '尚雯婕', 'laure shang',
  '萨顶顶', '薩頂頂', 'sa dingding',
  '黄龄', '黃齡', 'isabelle huang',
  '龚琳娜', '龔琳娜',
  '姚贝娜', '姚貝娜', 'bella yao',
  '许飞', '許飛',
  '何洁', '何潔',
  '叶炫清', '葉炫清',
  '银临', '銀臨',
  '双笙', '雙笙', '陈元汐', '陳元汐',
  '买辣椒也用券', '買辣椒也用券',
  '程璧',
  '曹方',
  '雷光夏',
  '万芳', '萬芳',
  '江美琪', 'maggie chiang',
  '许美静', '許美靜', 'mavis hee',
  '林凡', 'freya lim',
  '戴爱玲', '戴愛玲', 'princess ai',
  '关淑怡', '關淑怡', 'shirley kwan',
  '陈慧娴', '陳慧嫻', 'priscilla chan',
  '陈慧琳', '陳慧琳', 'kelly chen',
  '薛凯琪', '薛凱琪', 'fiona sit',
  '王菀之', 'ivana wong',
  '卢巧音', '盧巧音', 'candy lo',
  '吴雨霏', '吳雨霏', 'kary ng',
  '邓丽欣', '鄧麗欣', 'stephy tang',
  '连诗雅', '連詩雅', 'shiga lin',
  '菊梓乔', '菊梓喬', 'hana',
  '炎明熹', 'gigi yim',
  'aga', '江海迦',
  'gin lee', '李幸倪',
  '李玟', 'coco', 'coco lee', 'coco李玟', 'coco 李玟',
  '陶晶莹', '陶晶瑩',
  '蓝心湄', '藍心湄',
  '徐怀钰', '徐懷鈺', 'yuki',
  '侯湘婷',
  '李翊君',
  '裘海正',
  '潘越云', '潘越雲',
  '陈淑桦', '陳淑樺',
  '黄小琥', '黃小琥', 'tiger huang',
  '张清芳', '張清芳',
  '林晓培', '林曉培', 'shino',
  '杨乃文', '楊乃文', 'faith yang',
  '周蕙', 'where chou',
  '梁文音', 'rachel liang',
  '郭美美', 'jocie guo',
  '阿桑',
  '本兮',
  '梦然', '夢然',
  '井迪', '井迪儿', '井迪兒',
  '王靖雯', '王靖雯不胖',
  '潘美辰',
  '蔡淳佳', 'joi chua',
  '张悬', '張懸', '安溥', 'anpu', 'deserts xuan',
  '魏如昀',
  '家家', 'jiajia',
  '陈珊妮', '陳珊妮', 'sandee chan',
  '黄韵玲', '黃韻玲',
  '陈洁仪', '陳潔儀', 'kit chan',
  '彭羚', 'cass phang',
  '叶倩文', '葉蒨文', '葉倩文', 'sally yeh',
  '林忆莲', '徐小凤', '徐小鳳', '甄妮', '汪明荃', '邝美云', '鄺美雲', '周慧敏', '黎瑞恩', '汤宝如', '湯寶如', '王馨平', '李蕙敏', '赵学而', '趙學而', '何韵诗', '何韻詩', 'denise ho', '郑欣宜', '鄭欣宜', 'joyce cheng', '陈蕾', '陳蕾', 'serrini', '林二汶', '卢凯彤', '盧凱彤', 'ellen loo', '麦浚龙', // note: remove 麦浚龙 below
  '曾轶可', '曾軼可', 'yico tseng',
  '郁可唯', '吉克隽逸', '吉克雋逸', 'summer jike',
  '刘柏辛', '劉柏辛', 'lexie liu',
  '乃万', 'nineone',
  'vava', 'vava毛衍七',
  '万妮达', '萬妮達', 'vinida',
  '张艺兴', // wait - remove male below!
  '鞠婧祎', '鞠婧禕',
  '欧阳娜娜', '歐陽娜娜',
  '窦靖童', '竇靖童', 'leah dou',
  '阿兰', '阿蘭', 'alan',
  '萨吉', '薩吉',
  '王贰浪', '王貳浪',
  '小阿七',
  'en', // skip ambiguous
  '等什么君', '等什麼君', '邓寓君', '鄧寓君',
  '叶里', '葉里',
  '司南',
  '黄诗扶', '黃詩扶',
  '不才',
  '封茗囧菌',
  '洛天依', '初音未来', '初音未來', 'hatsune miku',
  '周二珂', '冯提莫', '馮提莫',
  '陈雪凝', '陳雪凝',
  '林小珂',
  '苏运莹', '蘇運瑩',
  '胡夏', // remove male!
  '徐梦圆', // remove!
  '于文文', 'kelly yu',
  '金玟岐', 'vanessa jin',
  '刘瑞琦', '劉瑞琦', 'richael liu',
  '陈势安', // male - remove!
  '王若琳', 'joanna wang',
  '顺子',
  '许哲珮', '許哲珮', 'peggy hsu',
  '张艾嘉', '張艾嘉',
  '辛晓琪',
  '卓文萱', 'genie chuo',
  '同恩',
  '蜜雪薇琪',
  '锦绣二重唱', '錦繡二重唱',
  's.h.e', 'she',
  'twins',
  '房东的猫', '房東的貓',
  'by2',
  '飞儿乐团', '飛兒樂團', 'f.i.r.', 'f.i.r',
  '牛奶咖啡',
  '火箭少女101', '硬糖少女303', 'the9', 'snh48',

  // J-Pop / K-Pop female solo & female-vocal groups
  '宇多田光', '宇多田ヒカル', 'hikaru utada', 'utada hikaru',
  '中岛美嘉', '中島美嘉', 'mika nakashima',
  '滨崎步', '濱崎步', '浜崎あゆみ', 'ayumi hamasaki',
  '仓木麻衣', '倉木麻衣', 'mai kuraki',
  '安室奈美惠', '安室奈美恵', 'namie amuro',
  '椎名林檎', 'sheena ringo', 'shiina ringo',
  '竹内玛莉亚', '竹内まりや', 'mariya takeuchi',
  '松任谷由实', '松任谷由実', 'yumi matsutoya',
  '中森明菜', 'akina nakamori',
  '松田圣子', '松田聖子', 'seiko matsuda',
  '坂井泉水', 'zard',
  'aimer', 'ado', 'lisa', 'milet', 'reona', 'ikura', 'lilas ikuta', '幾田りら',
  'aimyon', 'あいみょん', '爱缪', '愛繆',
  'yoasobi',
  'yorushika', 'ヨルシカ', '夜鹿',
  'zutomayo', 'ずっと真夜中でいいのに。', 'ずっと真夜中でいいのに',
  'minami', '美波',
  'kana nishino', '西野カナ', '西野加奈',
  'yui', 'miwa', 'ai otsuka', '大塚愛', '大冢爱',
  'koda kumi', '倖田來未',
  'perfume', 'babymetal', 'atarashii gakko!', 'scandal',
  'iu', '李知恩', '아이유',
  'taeyeon', '太妍', '泰妍', '태연',
  'boa', '宝儿', '寶兒',
  'ailee', 'heize', 'sunmi', 'chungha', 'hyuna', 'bibi', 'lee hi', 'baek yerin', 'bol4',
  'rosé', 'rose', 'jennie', 'jisoo',
  'blackpink', 'newjeans', 'twice', 'aespa', 'ive', 'le sserafim', '(g)i-dle', 'gidle',
  'red velvet', "girls' generation", '少女时代', '少女時代', 'itzy', 'mamamoo', 'fifty fifty',
  'illit', 'nmixx', 'stayc', 'oh my girl', 'gfriend', 'apink', '2ne1', 'wonder girls', 'kara', 'f(x)', 'miss a', 'sistar', 'exid', 'iz*one', 'dreamcatcher',

  // Western / Global female solo & female-vocal groups
  'taylor swift', 'adele', 'billie eilish', 'ariana grande', 'dua lipa', 'lady gaga',
  'rihanna', 'beyoncé', 'beyonce', 'sia', 'lana del rey', 'olivia rodrigo',
  'sabrina carpenter', 'katy perry', 'avril lavigne', 'p!nk', 'pink', 'miley cyrus',
  'selena gomez', 'demi lovato', 'camila cabello', 'halsey', 'lorde', 'carly rae jepsen',
  'doja cat', 'sza', 'mariah carey', 'whitney houston', 'celine dion', 'céline dion',
  'madonna', 'britney spears', 'christina aguilera', 'shakira', 'alicia keys',
  'amy winehouse', 'norah jones', 'ellie goulding', 'anne-marie', 'bebe rexha',
  'ava max', 'zara larsson', 'tove lo', 'charli xcx', 'chappell roan', 'gracie abrams',
  'phoebe bridgers', 'mitski', 'clairo', 'laufey', 'billie holiday', 'ella fitzgerald',
  'enya', 'sarah brightman', 'leona lewis', 'kelly clarkson', 'carrie underwood',
  'shania twain', 'alanis morissette', 'björk', 'bjork', 'sade', 'duffy', 'birdy',
  'aurora', 'florence + the machine', 'paramore', 'evanescence', 'the cranberries',
  'the carpenters', 'carpenters', 'no doubt', 'blondie', 'heart', 'spice girls',
  'destiny\'s child', 'little mix', 'fifth harmony', 'pussycat dolls', 'haim',
  'jennifer lopez', 'janet jackson', 'gwen stefani', 'fergie', 'nelly furtado',
  'kylie minogue', 'robyn', 'kate bush', 'stevie nicks', 'dolly parton', 'joni mitchell',
  'carole king', 'aretha franklin', 'nina simone', 'tina turner', 'cher', 'barbra streisand',
  'cyndi lauper', 'dido', 'colbie caillat', 'sara bareilles', 'regina spektor',
  'fiona apple', 'st. vincent', 'feist', 'lykke li', 'marina', 'melanie martinez',
  'kali uchis', 'summer walker', 'jhené aiko', 'jhene aiko', 'kehlani', 'h.e.r.',
  'nicki minaj', 'cardi b', 'megan thee stallion', 'ice spice', 'pinkpantheress',
  'tate mcrae', 'madison beer', 'alessia cara', 'julia michaels', 'hailee steinfeld',
  'meghan trainor', 'kesha', 'lizzo', 'normani', 'tinashe', 'fka twigs', 'sky ferreira',
  'beabadoobee', 'girl in red', 'mxmtoon', 'dodie', 'maisie peters', 'raye', 'jorja smith',
  'celeste', 'mabel', 'jess glynne', 'rita ora', 'paloma faith', 'emeli sandé', 'emeli sande',
  'jessie j', 'pixie lott', 'lily allen', 'kacey musgraves', 'brandi carlile', 'maren morris',
  'miranda lambert', 'hayley williams', 'chelsea cutler', 'sasha alex sloan', 'sasha sloan',
  'lenka', 'corinne bailey rae', 'kt tunstall', 'natasha bedingfield', 'vanessa carlton',
  'michelle branch', 'jewel', 'tracy chapman', 'suzanne vega', 'sheryl crow', 'natalie imbruglia',
  'm2m', 'alizee', 'alizée', 'indila', 'angèle', 'angele', 'aya nakamura', 'rosalía', 'rosalia',
  'karol g', 'becky g', 'anitta', 'tini', 'aita',
].filter(
  (name) =>
    // Sanity guard against any accidental typo
    name !== '麦浚龙' &&
    name !== '张艺兴' &&
    name !== '胡夏' &&
    name !== '徐梦圆' &&
    name !== '陈势安' &&
    name !== 'en',
);

const MALE_VOCAL_ARTISTS: readonly string[] = [
  // Mandopop / Cantopop / Chinese Folk, Rock, Hip-Hop solo male & male-fronted bands
  '周杰伦', '周杰倫', 'jay chou',
  '林俊杰', '林俊傑', 'jj lin',
  '陈奕迅', '陳奕迅', 'eason chan',
  '许嵩', '許嵩', 'vae',
  '李荣浩', '李榮浩', 'ronghao li',
  '赵雷', '趙雷',
  '薛之谦', '薛之謙', 'joker xue',
  '汪苏泷', '汪蘇瀧', 'silence wang',
  '毛不易',
  '伍佰', '伍佰 & china blue', '伍佰&china blue',
  '王力宏', 'leehom wang',
  '陶喆', 'david tao',
  '潘玮柏', '潘瑋柏', 'wilber pan',
  '张学友', '張學友', 'jacky cheung',
  '刘德华', '劉德華', 'andy lau',
  '黎明', 'leon lai',
  '郭富城', 'aaron kwok',
  '张国荣', '張國榮', 'leslie cheung',
  '谭咏麟', '譚詠麟', 'alan tam',
  '齐秦', '齊秦',
  '童安格',
  '周华健', '周華健', 'emil chau', 'wakin chau',
  '李宗盛', 'jonathan lee',
  '罗大佑', '羅大佑',
  '崔健',
  '许巍', '許巍',
  '朴树', '樸樹',
  '郑钧', '鄭鈞',
  '汪峰',
  '窦唯', '竇唯',
  '谢霆锋', '謝霆鋒', 'nicholas tse',
  '古巨基', 'leo ku',
  '李克勤', 'hacken lee',
  '陈百强', '陳百強', 'danny chan',
  '林子祥', 'george lam',
  '许冠杰', '許冠傑', 'sam hui',
  '郑伊健', '鄭伊健', 'ekin cheng',
  '任贤齐', '任賢齊', 'richie jen',
  '庾澄庆', '庾澄慶', 'harlem yu',
  '张信哲', '張信哲', 'jeff chang',
  '张宇', '張宇', 'phil chang',
  '巫启贤', '巫啟賢',
  '赵传', '趙傳',
  '周传雄', '周傳雄', 'steve chou', '小刚', '小剛',
  '姜育恒', '姜育恆',
  '费玉清', '費玉清',
  '林志炫', 'terry lin',
  '迪克牛仔',
  '游鸿明', '游鴻明',
  '熊天平',
  '郑中基', '鄭中基', 'ronald cheng',
  '曹格', 'gary chaw',
  '方大同', 'khalil fong',
  '卢广仲', '盧廣仲', 'crowd lu',
  '韦礼安', '韋禮安', 'weibird',
  '林宥嘉', 'yoga lin',
  '萧敬腾', '蕭敬騰', 'jam hsiao',
  '杨宗纬', '楊宗緯', 'aska yang',
  '周深', 'charlie zhou',
  '华晨宇', '華晨宇', 'hua chenyu',
  '梁博',
  '霍尊',
  '蔡徐坤', 'kun',
  '张杰', '張傑', 'jason zhang',
  '魏晨', 'vision wei',
  '苏醒', '蘇醒', 'allen su',
  '张远', '張遠', 'bird zhang',
  '陈楚生', '陳楚生',
  '俞灏明', '俞灝明',
  '王铮亮', '王錚亮',
  '胡彦斌', '胡彥斌', 'tiger hu',
  '孙楠', '孫楠',
  '杨坤', '楊坤',
  '满文军', '滿文軍',
  '沙宝亮', '沙寶亮',
  '刀郎',
  '庞龙', '龐龍',
  '郑源', '鄭源',
  '欢子', '歡子',
  '六哲',
  '光良', 'michael wong',
  '品冠', 'victor wong',
  '阿杜', 'a-do',
  '林宇中',
  '蔡旻佑', 'evan yo',
  '严爵', '嚴爵', 'yen-j',
  '李圣杰', '李聖傑', 'sam lee',
  '萧煌奇', '蕭煌奇', 'ricky hsiao',
  '毕书尽', '畢書盡', 'bii',
  '周兴哲', '周興哲', 'eric chou',
  '郭顶', '郭頂',
  '宋冬野',
  '马頔', '馬頔',
  '尧十三', '堯十三',
  '陈鸿宇', '陳鴻宇',
  '贰佰', '貳佰',
  '焦迈奇', '焦邁奇',
  '颜人中', '顏人中',
  '队长', '隊長', 'youngcaptain',
  '廖俊涛', '廖俊濤',
  '隔壁老樊', '樊凯杰',
  '柳爽',
  '裘德', 'jude',
  '郑润泽', '鄭潤澤',
  '姚六一',
  '李健',
  '老狼',
  '高晓松', '高曉松',
  '郑智化', '鄭智化',
  '黄品源', '黃品源',
  '伍思凯', '伍思凱',
  '陈升', '陳升',
  '王杰', '王傑', 'dave wang',
  '吕方', '呂方',
  '张镐哲', '張鎬哲',
  '张震岳', '張震嶽', 'ayal komod',
  '大张伟', '大張偉',
  '胡夏',
  '陈势安', '陳勢安', 'andrew tan',
  '张艺兴', '張藝興', 'lay', 'lay zhang',
  '鹿晗', 'luhan',
  '王嘉尔', '王嘉爾', 'jackson wang',
  '王源', '王俊凯', '王俊凱', '易烊千玺', '易烊千璽',
  '林彦俊', '范丞丞', '黄明昊', '朱正廷', '汪东城', '炎亚纶', '炎亞綸', '吴尊', '辰亦儒',
  '罗志祥', '羅志祥', 'show lo',
  '吴克群', '吳克群', 'kenji wu',
  '张栋梁', '張棟樑', 'nicholas teo',
  '胡歌', '霍建华', '肖战', '肖戰', '王一博', '成毅', '檀健次', '刘宇宁', '劉宇寧', '摩登兄弟刘宇宁', '摩登兄弟',
  '白敬亭', '井柏然', '魏大勋', '黄子韬', '黃子韜', 'z.tao',
  '麦浚龙', '麥浚龍', 'juno mak',
  '张敬轩', '張敬軒', 'hins cheung',
  '林家谦', '林家謙', 'terence lam',
  '陈柏宇', '陳柏宇', 'jason chan',
  '周柏豪', 'pakho chau',
  '许廷铿', '許廷鏗', 'alfred hui',
  '冯允谦', '馮允謙', 'jay fung',
  '姜涛', '姜濤', '卢瀚霆', '柳应廷', '吕爵安', 'mc 张天赋', 'mc张天赋', '张天赋', '張天賦',
  '关智斌', '關智斌', '洪卓立', '侧田', '側田', 'justin lo', '蓝奕邦', '藍奕邦', '黄耀明', '黃耀明', '许志安', '許志安', '苏永康', '蘇永康', '梁汉文', '梁漢文', '草蜢', '太极乐队', '太極樂隊',
  '吴青峰', '吳青峰', '苏打绿', '蘇打綠', 'sodagreen', '鱼丁糸', '魚丁糸',
  '艾热', 'gai周延', 'gai', '周延', '盛宇', '法老', '弹壳', '彈殼', '满舒克', '滿舒克',
  'jony j', 'tizzy t', '马思唯', '馬思唯', '姜云升', '姜雲升', '王以太', '艾福杰尼',
  '欧阳靖', '歐陽靖', 'mc jin', '热狗', '熱狗', 'mc hotdog', '顽童mj116', '頑童mj116',
  '瘦子e.so', 'e.so', '高尔宣', '高爾宣', 'osn', '娄峻硕', '婁峻碩', '派伟俊', '派偉俊',
  '李荣浩', '井胧', '井朧', '海来阿木', '海來阿木', '张泽熙', '徐秉龙', '徐秉龍',
  '谢帝', '謝帝', '杨和苏', '楊和蘇', '早安', 'capper', '沙一汀', 'digighetto',
  '李行亮', '金志文', '平安', '张磊', '張磊', '赵英俊', '趙英俊', '郝云', '郝雲', '房祖名', '柯有伦', '柯有倫', '窦骁', '黄渤', '黃渤', '陈小春', '陳小春', '杜德伟', '杜德偉', '钟汉良', '鍾漢良', '林志颖', '林志穎', '苏有朋', '蘇有朋', '吴奇隆', '吳奇隆', '陈志朋', '陳志朋', '钟镇涛', '鍾鎮濤', '温拿乐队',
  // Male-fronted Chinese bands & male duos/groups
  '五月天', 'mayday',
  'beyond',
  '动力火车', '動力火車', 'power station',
  '羽泉',
  '筷子兄弟',
  '水木年华', '水木年華',
  '好妹妹', '好妹妹乐队', '好妹妹樂隊',
  '纵贯线', '縱貫線', 'superband',
  '优客李林', '優客李林',
  '无印良品', '無印良品',
  '小虎队', '小虎隊',
  'f4', '飞轮海', '飛輪海', '5566', 'energy', 'tfboys', '时代少年团', '時代少年團', 'mirror',
  '信乐团', '信樂團', '苏见信', '蘇見信', '信',
  '逃跑计划', '逃跑計劃', 'escape plan',
  '草东没有派对', '草東沒有派對', 'no party for cao dong',
  '万能青年旅店', '萬能青年旅店', 'omnipotent youth society',
  '落日飞车', '落日飛車', 'sunset rollercoaster',
  '新裤子', '新褲子', 'new pants',
  '痛仰', '痛仰乐队', '痛仰樂隊',
  '二手玫瑰',
  '旅行团', '旅行團', '旅行团乐队', '旅行團樂隊',
  '黑豹乐队', '黑豹樂隊', '黑豹',
  '唐朝乐队', '唐朝樂隊', '唐朝',
  '零点乐队', '零點樂隊',
  '达达乐队', '達達樂隊',
  '达明一派', '達明一派',
  '五条人', '五條人',
  '棱镜', '稜鏡', '棱镜乐队',
  '盘尼西林', '盤尼西林',
  '回春丹', '橘子海', 'orange ocean', '康姆士', 'com\'z', '茄子蛋', 'egglplantegg', 'eggplantegg',
  '麋先生', '八三夭', '831', 'trp', 'mp魔幻力量', '宇宙人', 'cosmos people', '棉花糖', // wait: 棉花糖 is female vocal! exclude below
  '理想混蛋', 'bestards', '傻子与白痴', '傻子與白痴', 'deca joins', '老王乐队', '老王樂隊',
  '海龟先生', '海龜先生', '声音碎片', '聲音碎片', '重塑雕像的权利', '九连真人', '九連真人', '霓虹花园', '霓虹花園', '法兹乐队', '夏日入侵企画', '夏日入侵企劃', '声音玩具', '聲音玩具', '丢火车', '丟火車', '麻园诗人', '麻園詩人', '岛屿心情', '島嶼心情', '蛙池', // 蛙池 is female vocal! exclude below
  '花儿乐队', '花兒樂隊', '银河快递', '房东', // skip ambiguous

  // J-Pop / K-Pop male solo & male-fronted bands/groups
  '米津玄师', '米津玄師', 'kenshi yonezu',
  '藤井风', '藤井風', 'fujii kaze',
  'vaundy',
  'yuuri', '優里', '优里',
  '星野源', 'gen hoshino',
  '菅田将晖', '菅田将暉', 'masaki suda',
  '平井坚', '平井堅', 'ken hirai',
  '福山雅治', 'masaharu fukuyama',
  '小田和正', 'kazumasa oda',
  '玉置浩二', 'koji tamaki',
  '山下达郎', '山下達郎', 'tatsuro yamashita',
  '久石让', '久石讓', 'joe hisaishi',
  '坂本龙一', '坂本龍一', 'ryuichi sakamoto',
  '泽野弘之', '澤野弘之', 'hiroyuki sawano',
  'radwimps', 'official髭男dism', 'official hige dandism', 'king gnu', 'mrs. green apple',
  'one ok rock', 'back number', 'sekai no owari', 'mr.children', 'bump of chicken',
  'spitz', 'b\'z', 'glay', 'l\'arc-en-ciel', 'x japan', 'arashi', '岚', '嵐', 'smap', 'exile', 'snowman', 'sixtones', 'kenshi', 'imase', 'tani yuuki', 'natori', 'なとり', 'creepy nuts', 'spyair', 'uverworld', 'asian kung-fu generation', 'kana-boon', 'man with a mission', 'amazarashi', 'eve', 'sakanaction', 'サカナクション',
  'g-dragon', '权志龙', '權志龍', 'taeyang', 'jungkook', 'jimin', 'v', 'rm', 'suga', 'agust d', 'j-hope', 'jin',
  'baekhyun', '伯贤', '伯賢', 'jay park', 'dean', 'crush', 'zico', 'psy', 'rain', 'epikhig', 'epik high', 'loco', 'pH-1', 'beenzino', 'giriboy', 'paul blanco', '10cm',
  'bts', '防弹少年团', '防彈少年團', 'exo', 'bigbang', 'seventeen', 'stray kids', 'nct', 'nct 127', 'nct dream', 'enhypen', 'txt', 'tomorrow x together', 'ateez', 'shinee', 'super junior', 'tvxq', '东方神起', '東方神起', 'got7', 'monsta x', 'winner', 'ikon', 'treasure', 'riize', 'zerobaseone', 'day6', 'cnblue', 'ftisland', 'btob', 'beast', 'highlight', '2pm', 'infinite', 'block b', 'bap', 'the boyz',

  // Western / Global male solo & male-fronted bands/groups
  'ed sheeran', 'justin bieber', 'the weeknd', 'bruno mars', 'harry styles',
  'shawn mendes', 'charlie puth', 'post malone', 'drake', 'eminem', 'kanye west', 'ye',
  'kendrick lamar', 'travis scott', 'sam smith', 'john legend', 'john mayer',
  'jason mraz', 'james blunt', 'james arthur', 'lewis capaldi', 'troye sivan',
  'lauv', 'alec benjamin', 'conan gray', 'zayn', 'niall horan', 'liam payne',
  'louis tomlinson', 'michael jackson', 'elvis presley', 'elton john', 'billy joel',
  'stevie wonder', 'prince', 'frank sinatra', 'george michael', 'phil collins',
  'sting', 'bryan adams', 'richard marx', 'robbie williams', 'justin timberlake',
  'usher', 'chris brown', 'ne-yo', 'akon', 'pitbull', 'flo rida', 'calvin harris',
  'david guetta', 'avicii', 'alan walker', 'marshmello', 'martin garrix', 'kygo', 'zedd',
  'adam levine', 'benson boone', 'teddy swims', 'hozier', 'vance joy', 'pharrell williams',
  'frank ocean', 'tyler, the creator', 'snoop dogg', '2pac', 'tupac', 'the notorious b.i.g.',
  'jay-z', 'lil nas x', 'the kid laroi', 'kid laroi', 'khalid', 'giveon', 'daniel caesar',
  'joji', 'keshi', 'j. cole', 'asap rocky', 'a$ap rocky', 'future', 'metro boomin',
  '21 savage', 'lil uzi vert', 'playboi carti', 'lil wayne', 'lil baby', 'juice wrld',
  'xxxtentacion', 'pop smoke', 'mac miller', 'nf', 'logic', 'jack harlow', 'central cee',
  'stormzy', 'dave', 'bad bunny', 'j balvin', 'maluma', 'daddy yankee', 'ozuna', 'rauw alejandro',
  'enrique iglesias', 'ricky martin', 'luis fonsi', 'julio iglesias', 'andrea bocelli',
  'michael bublé', 'michael buble', 'josh groban', 'dean martin', 'nat king cole',
  'louis armstrong', 'bob marley', 'bob dylan', 'john lennon', 'paul mccartney',
  'david bowie', 'freddie mercury', 'eric clapton', 'bruce springsteen', 'tom petty',
  'neil young', 'leonard cohen', 'johnny cash', 'willie nelson', 'morgan wallen',
  'luke combs', 'zach bryan', 'chris stapleton', 'keith urban', 'tim mcgraw', 'blake shelton',
  'noah kahan', 'shaboozey', 'djo', 'stephen sanchez', 'jvke', 'd4vd', 'dominic fike',
  'omar apollo', 'steve lacy', 'brent faiyaz', 'bryson tiller', 'miguel', 'anderson .paak',
  'childish gambino', 'donald glover', 'khalid', 'jeremy zucker', 'blackbear', 'bazzi',
  'nf', 'machine gun kelly', 'mgk', 'yungblud', 'oliver tree', 'finneas', 'rex orange county',
  'mac demarco', 'tame impala', 'kevin parker', 'bon iver', 'sufjan stevens', 'elliott smith',
  'nick drake', 'jeff buckley', 'damien rice', 'ben howard', 'passenger', 'george ezra',
  'tom odell', 'calum scott', 'dean lewis', 'sam fender', 'dermot kennedy', 'rag\'n\'bone man',
  'olly murs', 'craig david', 'taio cruz', 'jason derulo', 'sean paul', 'shaggy', 'wiz khalifa',
  'pitbull', 'tiesto', 'tiësto', 'skrillex', 'deadmau5', 'diplo', 'porter robinson', 'madeon',
  'illenium', 'flume', 'odesza', 'fred again..', 'disclosure', 'daft punk',
  // Male-fronted Western bands & groups
  'coldplay', 'maroon 5', 'linkin park', 'onerepublic', 'imagine dragons', 'the beatles',
  'queen', 'pink floyd', 'led zeppelin', 'the rolling stones', 'nirvana', 'radiohead',
  'oasis', 'blur', 'muse', 'arctic monkeys', 'the strokes', 'the killers', 'green day',
  'blink-182', 'fall out boy', 'panic! at the disco', 'my chemical romance', 'twenty one pilots',
  'foo fighters', 'red hot chili peppers', 'metallica', 'guns n\' roses', 'ac/dc', 'bon jovi',
  'u2', 'aerosmith', 'eagles', 'the eagles', 'dire straits', 'deep purple', 'black sabbath',
  'iron maiden', 'system of a down', 'slipknot', 'rammstein', 'korn', 'disturbed', 'nickelback',
  '3 doors down', 'creed', 'pearl jam', 'soundgarden', 'alice in chains', 'smashing pumpkins',
  'weezer', 'incubus', 'the offspring', 'sum 41', 'simple plan', 'good charlotte', 'all time low',
  '5 seconds of summer', '5sos', 'one direction', 'backstreet boys', 'westlife', 'nsync', '*nsync',
  'boyzone', 'take that', 'blue', 'boyz ii men', 'jonas brothers', 'the vamps', 'why don\'t we',
  'the 1975', 'glass animals', 'foster the people', 'bastille', 'the script', 'snow patrol',
  'keane', 'travis', 'the fray', 'train', 'matchbox twenty', 'counting crows', 'goo goo dolls',
  'lifehouse', 'hoobastank', 'daughtry', 'skillet', 'three days grace', 'breaking benjamin',
  'starset', 'bring me the horizon', 'bmth', 'bad omens', 'sleep token', 'pierce the veil',
  'cage the elephant', 'vampire weekend', 'phoenix', 'two door cinema club', 'the neighbourhood',
  'cigarettes after sex', 'wallows', 'coin', 'lany', 'the band camino', 'ajr', 'fun.', 'walk the moon',
  'american authors', 'x ambassadors', 'kaleo', 'the lumineers', 'mumford & sons', 'of monsters and men',
  'the chainsmokers', 'major lazer', 'clean bandit', 'rudimental', 'swedish house mafia',
  'earth, wind & fire', 'bee gees', 'the beach boys', 'simon & garfunkel', 'hall & oates',
  'tears for fears', 'depeche mode', 'the cure', 'the smiths', 'joy division', 'new order',
  'talking heads', 'r.e.m.', 'the police', 'genesis', 'toto', 'journey', 'foreigner', 'boston',
  'kansas', 'styx', 'chicago', 'santana', 'van halen', 'def leppard', 'scorpions', 'europe',
  'wham!', 'modern talking', 'a-ha', 'duran duran', 'pet shop boys', 'michael learns to rock', 'mltr',
  'savage garden', 'before you exit', 'maroon5', 'onerepublic', 'm5', 'gorillaz', 'outkast',
  'migos', 'rae sremmurd', 'brockhampton', 'wu-tang clan', 'n.w.a', 'run-d.m.c.', 'beastie boys',
  'maneskinn', 'måneskin', 'maneskin',
].filter((name) => name !== '棉花糖' && name !== '蛙池' && name !== '房东');

const MIXED_VOCAL_ARTISTS: readonly string[] = [
  '凤凰传奇', '鳳凰傳奇',
  '玖月奇迹', '玖月奇蹟',
  '告五人', 'accusefive',
  '南拳妈妈', '南拳媽媽',
  'f.i.r.', // keep in female above — remove below
  '刺猬', '刺蝟', '刺猬乐队',
  'abba',
  'fleetwood mac',
  'black eyed peas', 'the black eyed peas',
  'pentatonix',
  'the xx',
  'oh wonder',
  'akmu', '乐童音乐家', '樂童音樂家',
  'kard',
  'roxette',
  'ace of base',
  'aqua',
  'vengaboys',
  'lady a', 'lady antebellum',
  'little big town',
  'the civil wars',
  'edward sharpe and the magnetic zeros',
  'the head and the heart',
  'of monsters and men',
  'daoko', // female
].filter((name) => name !== 'f.i.r.' && name !== 'daoko' && name !== 'of monsters and men');

// Add back female-fronted bands/artists that were filtered out of male/mixed above
const EXTRA_FEMALE_VOCAL_ARTISTS: readonly string[] = [
  '棉花糖', 'katncandix2',
  '蛙池',
  'daoko',
];

function normalizeArtistToken(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/\s+/g, ' ');
}

const FEMALE_SET = new Set<string>(
  [...FEMALE_VOCAL_ARTISTS, ...EXTRA_FEMALE_VOCAL_ARTISTS].map(normalizeArtistToken),
);
const MALE_SET = new Set<string>(MALE_VOCAL_ARTISTS.map(normalizeArtistToken));
const MIXED_SET = new Set<string>(MIXED_VOCAL_ARTISTS.map(normalizeArtistToken));

function classifySingleName(rawName: string): ArtistVocalGender {
  const full = normalizeArtistToken(rawName);
  if (!full) return 'unknown';

  if (MIXED_SET.has(full)) return 'mixed';
  if (FEMALE_SET.has(full)) return 'female';
  if (MALE_SET.has(full)) return 'male';

  // Handle parenthetical bilingual aliases like "田馥甄 (Hebe)" or "G.E.M. 邓紫棋"
  const candidates: string[] = [];
  const parenStripped = full.replace(/\s*[\(\[（【][^)\]）】]*[\)\]）】]\s*/g, ' ').replace(/\s+/g, ' ').trim();
  if (parenStripped && parenStripped !== full) {
    candidates.push(parenStripped);
  }
  const parenMatches = full.match(/[\(\[（【]([^)\]）】]+)[\)\]）】]/g);
  if (parenMatches) {
    for (const m of parenMatches) {
      const inner = m.slice(1, -1).trim();
      if (inner) candidates.push(inner);
    }
  }
  // Handle combined prefix/suffix like "G.E.M. 邓紫棋" or "CoCo李玟" or "MC HotDog 热狗"
  const hanOnly = full.replace(/[^\u4e00-\u9fff·]/g, '').trim();
  if (hanOnly.length >= 2 && hanOnly !== full) {
    candidates.push(hanOnly);
  }
  const latinOnly = full.replace(/[^a-z0-9\s.'!&+-]/g, ' ').replace(/\s+/g, ' ').trim();
  if (latinOnly.length >= 3 && latinOnly !== full) {
    candidates.push(latinOnly);
  }

  for (const cand of candidates) {
    if (MIXED_SET.has(cand)) return 'mixed';
    if (FEMALE_SET.has(cand)) return 'female';
    if (MALE_SET.has(cand)) return 'male';
  }

  return 'unknown';
}

/**
 * Classifies an artist (or artist list for a track) into lead vocal gender/timbre.
 * - For a solo artist name, returns 'female' | 'male' | 'mixed' | 'unknown'.
 * - For a multi-artist track (duet / feature), if both a male and female artist appear, returns 'mixed'.
 */
export function classifyArtistVocalGender(artistOrArtists: string | readonly string[]): ArtistVocalGender {
  if (typeof artistOrArtists === 'string') {
    const direct = classifySingleName(artistOrArtists);
    if (direct !== 'unknown') return direct;

    // Split explicit collaboration strings like "周杰伦 / 温岚" or "林俊杰 & 蔡卓妍"
    const parts = artistOrArtists
      .split(/\s*(?:\/|&|、|×|\bfeat\.?\b|\bft\.?\b|\bwith\b)\s*|\s+x\s+/i)
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length <= 1) {
      return direct;
    }
    return classifyArtistVocalGender(parts);
  }

  if (artistOrArtists.length === 0) return 'unknown';
  if (artistOrArtists.length === 1) {
    return classifySingleName(artistOrArtists[0] ?? '');
  }

  let hasFemale = false;
  let hasMale = false;
  let hasMixed = false;
  for (const a of artistOrArtists) {
    const g = classifySingleName(a);
    if (g === 'mixed') hasMixed = true;
    else if (g === 'female') hasFemale = true;
    else if (g === 'male') hasMale = true;
  }

  if (hasMixed || (hasFemale && hasMale)) return 'mixed';
  if (hasFemale) return 'female';
  if (hasMale) return 'male';
  return 'unknown';
}
