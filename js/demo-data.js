/* ==========================================================================
   REALISTIC HUST DEMO DATASET (MIRRORS TKB20262-FULL.xlsx EDGE CASES)
   ========================================================================== */
(function(root){
'use strict';
const TKB = (root.TKB = root.TKB || {});

const { ingestRowsToDB } = TKB.utils;

function buildDemoDB(){
  const H = ['Mã_lớp','Mã_lớp_kèm','Mã_HP','Tên_HP','Tên_HP_Tiếng_Anh','Khối_lượng','Thứ','Thời_gian','BĐ','KT','Kíp','Phòng','Loại_lớp','Tuần','Mã_QL','Ghi_chú','Chú ý','SLĐK','SL_Max','Trạng_thái','Cần_TN','TeachingType','Đợt_mở'];
  const W = '25-32,34-41', EVEN = '26,28,30,32,34,36,38,40', R = 'Đăng ký', Std = 'CT CHUẨN';
  const rows = [
    ['Cập nhật TKB Kỳ 2026.2 — Bộ dữ liệu mô phỏng đầy đủ định dạng HUST'],
    H,
    // IT3011 (LT+BT, K71S + Chú ý chưa mở ĐK, Huỷ lớp dấu hỏi trên y)
    ['171100','171100','IT3011','Cấu trúc dữ liệu và thuật toán','Data Structures & Algorithms','2(2-1-0-4)',2,'06:45-08:15','','','','D9-301','LT',W,Std,'CNTT K69-K70','',110,120,R,'','Offline','AB'],
    ['171101','171100','IT3011','Cấu trúc dữ liệu và thuật toán','Data Structures & Algorithms','2(2-1-0-4)',4,'08:25-09:55','','','','D9-402','BT',W,Std,'CNTT K69-K70','',38,45,R,'','Offline','AB'],
    ['171102','171100','IT3011','Cấu trúc dữ liệu và thuật toán','Data Structures & Algorithms','2(2-1-0-4)',5,'12:30-14:00','','','','B1-302','BT',W,Std,'CNTT K69-K70','',41,45,R,'','Offline','AB'],
    ['171110','171110','IT3011','Cấu trúc dữ liệu và thuật toán','Data Structures & Algorithms','2(2-1-0-4)',3,'09:20-11:00','','','','B1-204','LT',W,Std,'Toàn trường','',88,120,R,'','Offline','AB'],
    ['171111','171110','IT3011','Cấu trúc dữ liệu và thuật toán','Data Structures & Algorithms','2(2-1-0-4)',5,'09:20-11:00','','','','B1-305','BT',W,Std,'Toàn trường','',34,45,R,'','Offline','AB'],
    ['171112','171110','IT3011','Cấu trúc dữ liệu và thuật toán','Data Structures & Algorithms','2(2-1-0-4)',6,'14:10-15:50','','','','T-512','BT',W,Std,'**CNTT -2-K71S','Lớp mở cho K71, chưa mở đăng ký',12,45,R,'','Offline','AB'],
    ['179035','179035','IT3011','Cấu trúc dữ liệu và thuật toán','Data Structures & Algorithms','2(2-1-0-4)',2,'09:20-11:00','','','','D9-201','LT+BT',W,Std,'Lớp bị huỷ','',0,60,'Huỷ lớp','','Offline','AB'],

    // IT3080 (LT+BT + TN mã 77xxxx + Cần_TN = TN)
    ['173210','173210','IT3080','Mạng máy tính','Computer Networks','3(3-0-1-6)',4,'09:20-11:45','','','','NhaT-KT-205','LT+BT',W,Std,'Toàn trường','',60,80,R,'TN','Offline','AB'],
    ['173211','173211','IT3080','Mạng máy tính','Computer Networks','3(3-0-1-6)',5,'14:10-16:45','','','','B1-304','LT+BT',W,Std,'Toàn trường','',44,80,R,'TN','Offline','AB'],
    ['173212','173212','IT3080','Mạng máy tính','Computer Networks','3(3-0-1-6)',2,'12:30-14:55','','','','TTB4-101','LT+BT',W,Std,'CNTT K70','',55,80,R,'TN','Blend','AB'],
    ['770801','770801','IT3080','Mạng máy tính','Computer Networks','3(3-0-1-6)',2,'15:05-17:30','','','','B1-404','TN','28,30,32,34,36',Std,'Kíp TN tuần chẵn','',18,24,R,'','Offline','AB'],
    ['770802','770802','IT3080','Mạng máy tính','Computer Networks','3(3-0-1-6)',6,'08:25-11:00','','','','B1-404','TN','29,31,35,37,39',Std,'Kíp TN tuần lẻ','',15,24,R,'','Offline','AB'],
    ['770803','770803','IT3080','Mạng máy tính','Computer Networks','3(3-0-1-6)',3,'14:10-16:45','','','','B1-405','TN','28,30,32,34,36',Std,'Kíp TN tuần chẵn','',20,24,R,'','Offline','AB'],

    // IT3090 (Xen kẽ tuần + Kết thúc ĐK)
    ['174001','174001','IT3090','Cơ sở dữ liệu','Database Systems','3(3-1-0-6)',3,'08:25-11:00','','','','D9-501','LT+BT',W,Std,'Toàn trường','',76,90,R,'','Offline','AB'],
    ['174002','174002','IT3090','Cơ sở dữ liệu','Database Systems','3(3-1-0-6)',4,'12:30-14:00','','','','B1-303','LT+BT',EVEN,Std,'Xen kẽ tuần chẵn','',40,60,R,'','Offline','AB'],
    ['174002','174002','IT3090','Cơ sở dữ liệu','Database Systems','3(3-1-0-6)',6,'09:20-11:45','','','','D9-302','LT+BT',W,Std,'Xen kẽ tuần chẵn','',40,60,R,'','Offline','AB'],
    ['174008','174008','IT3090','Cơ sở dữ liệu','Database Systems','3(3-1-0-6)',7,'08:25-11:00','','','','D6-201','LT+BT',W,Std,'Đã đóng ĐK','',80,80,'Kết thúc ĐK','','Offline','AB'],

    // SSH1141 (Blend / OMO / Đợt A / B / Đang xếp TKB)
    ['175001','175001','SSH1141','Lịch sử Đảng Cộng sản Việt Nam','History of VCP','2(2-0-0-4)',3,'15:05-16:45','','','','D3-5-301','LT',W,Std,'Toàn trường','',142,160,R,'','Offline','A'],
    ['175002','175002','SSH1141','Lịch sử Đảng Cộng sản Việt Nam','History of VCP','2(2-0-0-4)',5,'12:30-14:00','','','','C2-201','LT',W,Std,'Toàn trường','',118,160,R,'','Offline','AB'],
    ['175003','175003','SSH1141','Lịch sử Đảng Cộng sản Việt Nam','History of VCP','2(2-0-0-4)',2,'09:20-11:00','','','','ONLINE-TEAMS','LT',W,Std,'(Blend)-Online Teams','',155,180,R,'','Blend','AB'],
    ['175004','175004','SSH1141','Lịch sử Đảng Cộng sản Việt Nam','History of VCP','2(2-0-0-4)',6,'12:30-14:00','','','','C7-101','LT',W,Std,'Toàn trường','',90,160,R,'','OMO','B'],
    ['175005','175005','SSH1141','Lịch sử Đảng Cộng sản Việt Nam','History of VCP','2(2-0-0-4)',4,'15:05-16:45','','','','D5-202','LT',W,Std,'Chờ phân giảng viên','Chưa mở đăng ký',0,140,'Đang xếp TKB','','Offline','AB'],

    // IT3100 (Fallback BĐ/KT + Kíp = Chiều + Trống SLĐK)
    ['178001','178001','IT3100','Lập trình hướng đối tượng','Object-Oriented Programming','2(2-0-1-4)',3,'','1','2','Chiều','B1-302','LT',W,Std,'CNTT','','',40,R,'','Offline','AB'],
    ['178002','178002','IT3100','Lập trình hướng đối tượng','Object-Oriented Programming','2(2-0-1-4)',5,'08:25-10:05','','','','B1-401','LT',W,Std,'CNTT','','',100,R,'','Offline','AB'],

    // IT3150 (Đồ án không cố định giờ)
    ['178801','178801','IT3150','Đồ án Project I','Project I','2(0-0-4-4)','','','','','','','ĐA',W,Std,'Hướng dẫn đồ án','',25,40,R,'','Offline','AB'],

    // PE1024, PE1034, PE1044 (Nhóm tự chọn K/N)
    ['176101','176101','PE1024','Cầu lông 1','Badminton 1','0(0-0-2-0)',2,'08:25-09:55','','','','NTD-Sân 2','TH',W,Std,'Nhà thi đấu','',28,35,R,'','Offline','AB'],
    ['176102','176102','PE1024','Cầu lông 1','Badminton 1','0(0-0-2-0)',3,'14:10-15:40','','','','NTD-Sân 1','TH',W,Std,'Nhà thi đấu','',31,35,R,'','Offline','AB'],
    ['176201','176201','PE1034','Bóng bàn 1','Table Tennis 1','0(0-0-2-0)',4,'15:05-16:45','','','','NTD-Tầng 2','TH',W,Std,'Nhà thi đấu','',20,35,R,'','Offline','AB'],
    ['176301','176301','PE1044','Bóng rổ 1','Basketball 1','0(0-0-2-0)',6,'15:05-16:45','','','','SVD-Bách Khoa','TH',W,Std,'Sân ngoài trời','',24,35,R,'','Offline','AB'],

    // BF4518 (2 phòng lab song song cùng giờ)
    ['179101','179101','BF4518','Thí nghiệm công nghệ sinh học','Biotech Lab','2(0-0-4-4)',5,'08:25-11:45','','','','C4-201','LT+BT',W,Std,'Phòng lab 1','',15,30,R,'','Offline','AB'],
    ['179101','179101','BF4518','Thí nghiệm công nghệ sinh học','Biotech Lab','2(0-0-4-4)',5,'08:25-11:45','','','','C4-202','LT+BT',W,Std,'Phòng lab 2','',15,30,R,'','Offline','AB'],

    // EM1170 (Kíp Tối) & MI2020 (KSCSDT)
    ['179001','179001','EM1170','Pháp luật đại cương','Introduction to Law','2(2-0-0-4)',4,'16:00-17:30','','','','C9-201','LT',W,Std,'Toàn trường','',132,140,R,'','Offline','AB'],
    ['179002','179002','EM1170','Pháp luật đại cương','Introduction to Law','2(2-0-0-4)',3,'17:45-19:25','1','2','Tối','No5-40TQB','LT',W,Std,'Lớp buổi tối','',65,120,R,'','Offline','AB'],
    ['179601','179601','MI2020','Xác suất thống kê','Probability & Statistics','3(2-2-0-6)',5,'12:30-14:55','','','','D7-304','LT+BT',W,'KSCSDT','Kỹ sư chuyên sâu ĐT','',42,60,R,'','Offline','AB'],

    // MSE3019 (Thí nghiệm luân phiên 6 phòng khác nhau qua 6 tuần — 1 mã lớp 779020)
    ['779020','779020','MSE3019','Thí nghiệm II','Materials Lab II','2(0-0-4-4)',5,'12:30-17:30','','','','D8-701','TN','28',Std,'Kíp TN luân phiên','',12,20,R,'','Offline','AB'],
    ['779020','779020','MSE3019','Thí nghiệm II','Materials Lab II','2(0-0-4-4)',5,'12:30-17:30','','','','C14B','TN','29',Std,'Kíp TN luân phiên','',12,20,R,'','Offline','AB'],
    ['779020','779020','MSE3019','Thí nghiệm II','Materials Lab II','2(0-0-4-4)',5,'12:30-17:30','','','','Nha B-102','TN','30',Std,'Kíp TN luân phiên','',12,20,R,'','Offline','AB'],
    ['779020','779020','MSE3019','Thí nghiệm II','Materials Lab II','2(0-0-4-4)',5,'12:30-17:30','','','','C5-301A','TN','31',Std,'Kíp TN luân phiên','',12,20,R,'','Offline','AB'],
    ['779020','779020','MSE3019','Thí nghiệm II','Materials Lab II','2(0-0-4-4)',5,'12:30-17:30','','','','C14B','TN','32',Std,'Kíp TN luân phiên','',12,20,R,'','Offline','AB'],
    ['779020','779020','MSE3019','Thí nghiệm II','Materials Lab II','2(0-0-4-4)',5,'12:30-17:30','','','','C5-10-101','TN','34',Std,'Kíp TN luân phiên','',12,20,R,'','Offline','AB'],

    // PH1110 (Nhóm 2: Tích hợp có Lớp bảo lưu TN ảo NULL giờ + 2 kíp TN thật)
    ['172101','172101','PH1110','Vật lý đại cương I','General Physics I','3(2-1-1-6)',2,'12:30-14:55','','','','D9-201','LT+BT',W,Std,'Toàn trường','',90,120,R,'TN','Offline','AB'],
    ['172102','172102','PH1110','Vật lý đại cương I','General Physics I','3(2-1-1-6)',6,'06:45-09:10','','','','D6-102','LT+BT',W,Std,'Toàn trường','',75,120,R,'TN','Offline','AB'],
    ['771101','771101','PH1110','Vật lý đại cương I','General Physics I','3(2-1-1-6)',4,'15:05-17:30','','','','D3-201','TN','28,30,32,34,36',Std,'Kíp TN tuần chẵn','',18,24,R,'','Offline','AB'],
    ['771102','771102','PH1110','Vật lý đại cương I','General Physics I','3(2-1-1-6)',5,'15:05-17:30','','','','D3-201','TN','29,31,35,37,39',Std,'Kíp TN tuần lẻ','',16,24,R,'','Offline','AB'],
    ['771199','771199','PH1110','Vật lý đại cương I','General Physics I','3(2-1-1-6)','','','','','','','TN','',Std,'Lớp bảo lưu thí nghiệm (đã qua TN kỳ trước)','',40,200,R,'','Offline','AB']
  ];
  return ingestRowsToDB(rows, 1, 'TKB20262-Demo.xlsx', true);
}

TKB.demoData = {
  buildDemoDB
};

})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : window));
