'use strict';

const { hashPassword } = require('../lib/auth');

const MAX_LOAD_USERS = 500;
const LOAD_PASSWORD = '123456';
const LOAD_STUDENT_PATTERN = 'load___';

// 姓名、学院、专业等字段按序号确定性地生成：
// 同一序号每次生成的结果一致，便于复现和核对 CSV。
const SURNAMES = [
  '王', '李', '张', '刘', '陈', '杨', '黄', '赵', '吴', '周',
  '徐', '孙', '马', '朱', '胡', '郭', '何', '高', '林', '罗',
  '郑', '梁', '谢', '宋', '唐', '许', '韩', '冯', '邓', '曹',
  '彭', '曾', '肖', '田', '董', '袁', '潘', '于', '蒋', '蔡',
  '余', '杜', '叶', '程', '苏', '魏', '吕', '丁', '任', '沈',
  '姚', '卢', '姜', '崔', '钟', '谭', '陆', '汪', '范', '金',
  '石', '廖', '贾', '夏', '韦', '付', '方', '白', '邹', '孟',
  '熊', '秦', '邱', '江', '尹', '薛', '闫', '段', '雷', '侯',
  '龙', '史', '陶', '黎', '贺', '顾', '毛', '郝', '龚', '邵',
  '万', '钱', '严', '覃', '武', '戴', '莫', '孔', '向', '汤'
];

const MALE_GIVEN_NAMES = [
  '伟', '强', '磊', '军', '洋', '勇', '杰', '涛', '明', '超',
  '刚', '平', '辉', '鹏', '华', '飞', '鑫', '波', '斌', '宇',
  '浩', '凯', '健', '俊', '帆', '帅', '昊', '阳', '晨', '睿',
  '博', '龙', '虎', '峰', '亮', '宁', '旭', '坤', '岩', '毅',
  '子轩', '浩然', '宇轩', '梓豪', '俊杰', '志强', '建国', '建军', '文博', '嘉豪',
  '天宇', '泽宇', '明轩', '子豪', '家豪', '一鸣', '思远', '致远', '承宇', '景行',
  '书豪', '亦辰', '沐阳', '奕辰', '柏宇', '航宇', '皓轩', '锦程', '铭泽', '瑞霖',
  '少杰', '世豪', '伟杰', '晓东', '晓峰', '新华', '志远', '志明', '文杰', '海涛'
];

const FEMALE_GIVEN_NAMES = [
  '芳', '娜', '敏', '静', '丽', '艳', '娟', '霞', '玲', '丹',
  '萍', '红', '雪', '婷', '倩', '颖', '洁', '琳', '璐', '瑶',
  '欣', '悦', '彤', '萱', '琪', '婧', '妍', '媛', '晶', '梅',
  '兰', '菊', '荷', '薇', '蓉', '蕾', '莉', '燕', '慧', '秀',
  '秀英', '桂英', '玉兰', '秀兰', '桂兰', '梦琪', '雨桐', '梓萱', '思琪', '嘉怡',
  '欣怡', '子涵', '一诺', '晨曦', '诗涵', '若曦', '语嫣', '佳怡', '静怡', '雅琪',
  '婉婷', '梦瑶', '雨欣', '晓燕', '春梅', '红梅', '丽娟', '丽华', '秀梅', '玉梅',
  '海燕', '晓红', '晓丽', '小芳', '小红', '婷婷', '悦悦', '甜甜', '露露', '萌萌'
];

const COLLEGE_MAJORS = [
  { college: '计算机学院', major: '计算机科学与技术' },
  { college: '计算机学院', major: '软件工程' },
  { college: '计算机学院', major: '网络工程' },
  { college: '计算机学院', major: '信息安全' },
  { college: '计算机学院', major: '人工智能' },
  { college: '计算机学院', major: '数据科学与大数据技术' },
  { college: '信息工程学院', major: '电子信息工程' },
  { college: '信息工程学院', major: '通信工程' },
  { college: '信息工程学院', major: '物联网工程' },
  { college: '经济管理学院', major: '工商管理' },
  { college: '经济管理学院', major: '会计学' },
  { college: '经济管理学院', major: '电子商务' },
  { college: '经济管理学院', major: '市场营销' },
  { college: '外国语学院', major: '英语' },
  { college: '外国语学院', major: '日语' },
  { college: '外国语学院', major: '商务英语' },
  { college: '机械工程学院', major: '机械设计制造及其自动化' },
  { college: '机械工程学院', major: '车辆工程' },
  { college: '数学与统计学院', major: '数学与应用数学' },
  { college: '数学与统计学院', major: '统计学' },
  { college: '艺术设计学院', major: '视觉传达设计' },
  { college: '艺术设计学院', major: '环境设计' },
  { college: '文法学院', major: '汉语言文学' },
  { college: '文法学院', major: '法学' }
];

const AGE_POOL = [18, 19, 19, 20, 20, 20, 21, 21, 22, 22, 23, 24, 25, 26, 28, 30, 32, 35];

const PHONE_PREFIXES = [
  '130', '131', '132', '133', '135', '136', '137', '138', '139', '150',
  '151', '152', '153', '155', '156', '157', '158', '159', '176', '177',
  '180', '181', '182', '183', '185', '186', '187', '188', '189', '199'
];

function normalizeCount(value, fallback = 100) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.max(1, Math.min(MAX_LOAD_USERS, Math.floor(number)));
}

function loadStudentNo(index) {
  return `load${String(index).padStart(3, '0')}`;
}

function loadPhone(index) {
  const prefix = PHONE_PREFIXES[(index - 1) % PHONE_PREFIXES.length];
  const tail = String(10000000 + ((index * 7919) % 90000000));
  return `${prefix}${tail}`;
}

function loadName(index) {
  const pool = index % 2 === 0 ? FEMALE_GIVEN_NAMES : MALE_GIVEN_NAMES;
  const key = (index * 97) % (SURNAMES.length * pool.length);
  return SURNAMES[Math.floor(key / pool.length)] + pool[key % pool.length];
}

function loadAge(index) {
  return AGE_POOL[(index * 11) % AGE_POOL.length];
}

function loadGender(index) {
  return index % 2 === 0 ? '女' : '男';
}

function profileFor(index) {
  const pair = COLLEGE_MAJORS[(index * 13) % COLLEGE_MAJORS.length];
  const year = 2022 + (index % 4);
  const classNo = (index % 6) + 1;
  return {
    gender: loadGender(index),
    college: pair.college,
    major: pair.major,
    grade: `${year}级`,
    class_name: `${pair.major}${String(year).slice(2)}0${classNo}班`,
    email: `${loadStudentNo(index)}@stu.example.edu.cn`
  };
}

/**
 * 幂等创建压测学生账号：load001 ... loadN。
 * 所有账号共用演示密码 123456，只用于本地并发实验。
 */
async function ensureLoadUsers(executor, count) {
  const total = normalizeCount(count);
  const passwordHash = hashPassword(LOAD_PASSWORD);

  for (let index = 1; index <= total; index += 1) {
    await executor.query(
      `INSERT INTO users (student_no, password_hash, name, phone, age, role, status)
       VALUES (?, ?, ?, ?, ?, 'student', 'active')
       ON DUPLICATE KEY UPDATE
         password_hash = VALUES(password_hash),
         name = VALUES(name),
         phone = VALUES(phone),
         age = VALUES(age),
         role = 'student',
         status = 'active'`,
      [
        loadStudentNo(index),
        passwordHash,
        loadName(index),
        loadPhone(index),
        loadAge(index)
      ]
    );
  }

  const [rows] = await executor.query(
    `SELECT id, student_no, name, phone, age
     FROM users
     WHERE student_no LIKE ?
     ORDER BY student_no
     LIMIT ${total}`,
    [LOAD_STUDENT_PATTERN]
  );
  return rows.map((row) => {
    const index = Number(String(row.student_no).replace(/^load/, ''));
    return { ...row, ...profileFor(index) };
  });
}

async function countLoadUsers(executor) {
  const [[row]] = await executor.query(
    `SELECT COUNT(*) AS total FROM users WHERE student_no LIKE ?`,
    [LOAD_STUDENT_PATTERN]
  );
  return Number(row.total);
}

/** 清理压测账号的报名记录；通知表通过外键级联删除。 */
async function clearLoadEnrollments(executor) {
  const [result] = await executor.query(
    `DELETE e FROM enrollments e
     JOIN users u ON u.id = e.user_id
     WHERE u.student_no LIKE ?`,
    [LOAD_STUDENT_PATTERN]
  );
  return Number(result.affectedRows || 0);
}

/** 仅生成 CSV 用的数据行，不写数据库，便于单独导出数据集文件。 */
function buildDatasetRows(count) {
  const total = normalizeCount(count);
  const rows = [];
  for (let index = 1; index <= total; index += 1) {
    rows.push({
      student_no: loadStudentNo(index),
      name: loadName(index),
      age: loadAge(index),
      phone: loadPhone(index),
      ...profileFor(index)
    });
  }
  return rows;
}

function csvEscape(value) {
  return `"${String(value === null || value === undefined ? '' : value).replace(/"/g, '""')}"`;
}

function buildDatasetCsv(users) {
  const header = [
    'student_no', 'name', 'gender', 'age', 'phone',
    'college', 'major', 'grade', 'class_name', 'email',
    'password', 'role', 'status', 'note'
  ];
  const lines = [header.map(csvEscape).join(',')];
  for (const user of users) {
    lines.push([
      user.student_no,
      user.name,
      user.gender,
      user.age,
      user.phone,
      user.college,
      user.major,
      user.grade,
      user.class_name,
      user.email,
      LOAD_PASSWORD,
      'student',
      'active',
      '并发压测账号'
    ].map(csvEscape).join(','));
  }
  return lines.join('\r\n');
}

module.exports = {
  MAX_LOAD_USERS,
  LOAD_PASSWORD,
  normalizeCount,
  loadStudentNo,
  loadPhone,
  loadName,
  ensureLoadUsers,
  countLoadUsers,
  clearLoadEnrollments,
  buildDatasetRows,
  buildDatasetCsv
};
