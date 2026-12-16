-- 在线培训报名系统 V2.2.0 数据库结构
-- 目标库：online_registration（需先由 DBA 创建）
-- 字符集：utf8mb4 / InnoDB

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

DROP TABLE IF EXISTS notifications;
DROP TABLE IF EXISTS audit_logs;
DROP TABLE IF EXISTS enrollments;
DROP TABLE IF EXISTS class_sessions;
DROP TABLE IF EXISTS courses;
DROP TABLE IF EXISTS users;

SET FOREIGN_KEY_CHECKS = 1;

CREATE TABLE users (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  student_no VARCHAR(20) NOT NULL COMMENT '学号/登录名',
  password_hash VARCHAR(255) NOT NULL COMMENT 'scrypt 加盐哈希',
  name VARCHAR(50) NOT NULL COMMENT '姓名',
  phone VARCHAR(11) DEFAULT NULL COMMENT '手机号',
  age TINYINT UNSIGNED DEFAULT NULL COMMENT '年龄',
  role ENUM('student','teacher','admin') NOT NULL DEFAULT 'student' COMMENT '角色',
  status ENUM('active','disabled') NOT NULL DEFAULT 'active' COMMENT '状态',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_users_student_no (student_no),
  KEY idx_users_role (role)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='用户表';

CREATE TABLE courses (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  course_code VARCHAR(20) NOT NULL COMMENT '课程编号',
  title VARCHAR(100) NOT NULL COMMENT '课程名称',
  description TEXT COMMENT '课程简介',
  teacher VARCHAR(50) NOT NULL COMMENT '授课教师',
  teacher_id INT UNSIGNED DEFAULT NULL COMMENT '教师账号（users.id，role=teacher）',
  credits DECIMAL(3,1) NOT NULL DEFAULT 2.0 COMMENT '学分',
  category VARCHAR(30) DEFAULT NULL COMMENT '类别',
  status ENUM('open','closed') NOT NULL DEFAULT 'open' COMMENT '状态',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_courses_code (course_code),
  KEY idx_courses_status (status),
  KEY idx_courses_teacher (teacher_id),
  CONSTRAINT fk_courses_teacher FOREIGN KEY (teacher_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='课程表';

CREATE TABLE class_sessions (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  course_id INT UNSIGNED NOT NULL,
  class_code VARCHAR(20) NOT NULL COMMENT '班次编号',
  name VARCHAR(50) NOT NULL COMMENT '班次名称',
  weekday TINYINT UNSIGNED NOT NULL COMMENT '1=周一 ... 7=周日',
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  location VARCHAR(100) NOT NULL,
  capacity INT UNSIGNED NOT NULL COMMENT '容量',
  booked INT UNSIGNED NOT NULL DEFAULT 0 COMMENT '已报名人数',
  last_reg_seq INT UNSIGNED NOT NULL DEFAULT 0 COMMENT '班次内报名号高水位，避免每次报名扫描 MAX(报名号)',
  semester VARCHAR(20) DEFAULT NULL,
  status ENUM('open','closed') NOT NULL DEFAULT 'open',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_classes_code (class_code),
  KEY idx_classes_course (course_id),
  KEY idx_classes_course_status (course_id, status),
  KEY idx_classes_time (weekday, start_time, end_time),
  CONSTRAINT fk_classes_course FOREIGN KEY (course_id) REFERENCES courses (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='班次表';

CREATE TABLE enrollments (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  reg_no VARCHAR(32) NOT NULL COMMENT '报名号',
  user_id INT UNSIGNED NOT NULL,
  class_id INT UNSIGNED NOT NULL,
  phone VARCHAR(11) NOT NULL,
  age TINYINT UNSIGNED NOT NULL,
  status ENUM('confirmed','cancelled') NOT NULL DEFAULT 'confirmed',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  cancelled_at DATETIME DEFAULT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_enroll_reg_no (reg_no),
  UNIQUE KEY uk_enroll_user_class (user_id, class_id),
  UNIQUE KEY uk_enroll_phone_class (phone, class_id),
  KEY idx_enroll_class (class_id),
  KEY idx_enroll_class_status (class_id, status),
  KEY idx_enroll_user (user_id),
  KEY idx_enroll_user_status (user_id, status),
  KEY idx_enroll_created (created_at),
  CONSTRAINT fk_enroll_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_enroll_class FOREIGN KEY (class_id) REFERENCES class_sessions (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='报名记录表';

CREATE TABLE notifications (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  enrollment_id BIGINT UNSIGNED NOT NULL,
  channel ENUM('sms','inapp') NOT NULL DEFAULT 'sms',
  recipient VARCHAR(20) NOT NULL,
  content VARCHAR(255) NOT NULL,
  status ENUM('sent','failed','pending') NOT NULL DEFAULT 'sent',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_notify_enrollment (enrollment_id),
  CONSTRAINT fk_notify_enrollment FOREIGN KEY (enrollment_id) REFERENCES enrollments (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='通知表';

CREATE TABLE audit_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  actor_id INT UNSIGNED DEFAULT NULL,
  action VARCHAR(50) NOT NULL,
  target_type VARCHAR(30) DEFAULT NULL,
  target_id VARCHAR(50) DEFAULT NULL,
  detail TEXT,
  ip VARCHAR(45) DEFAULT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_audit_action (action),
  KEY idx_audit_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='审计日志表';
