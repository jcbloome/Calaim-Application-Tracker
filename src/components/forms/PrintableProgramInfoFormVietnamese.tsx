'use client';

import React from 'react';
import { PrintableFormLayout } from './PrintableFormLayout';
import { DECLARATION_OF_ELIGIBILITY_MOTHBALLED } from '@/lib/declaration-of-eligibility';

interface PrintableProgramInfoFormVietnameseProps {
  applicationId?: string;
  showPrintButton?: boolean;
}

export function PrintableProgramInfoFormVietnamese({
  applicationId,
  showPrintButton = true
}: PrintableProgramInfoFormVietnameseProps) {
  return (
    <PrintableFormLayout
      title="Thong tin chuong trinh CalAIM va xac nhan"
      subtitle="Ho tro cong dong cho chuyen tiep sang song ho tro"
      formType="generic"
      applicationData={{ id: applicationId }}
      showPrintButton={showPrintButton}
    >
      <div className="space-y-6 text-sm print:text-xs">
        <div className="p-4 print:p-6 border print:border-black">
          <h3 className="text-lg font-semibold text-gray-900 print:text-black mb-4">
            Vai tro cua Connections Care Home Consultants
          </h3>
          <p className="text-sm print:text-xs text-gray-700 print:text-black">
            Trong 35 nam qua, Connections da ho tro gia dinh tu chi tra tim co so cham soc phu hop. Hien nay,
            chung toi hop tac voi cac MCP voi vai tro nha cung cap CS, ho tro giai thich chuong trinh, tim co so tham gia,
            dieu phoi giay to va danh gia, va ket noi voi MCP de xin phe duyet CS. Sau khi thanh vien duoc tiep nhan,
            chung toi tiep tuc cu MSW den RCFE/ARF de kiem tra chat luong hang thang va dieu phoi cham soc lien tuc.
          </p>
        </div>

        <div className="p-4 print:p-6 border print:border-black">
          <h3 className="text-lg font-semibold text-gray-900 print:text-black mb-4">
            Tam quan trong cua nguoi lien he ISP
          </h3>
          <p className="text-sm print:text-xs text-gray-700 print:text-black">
            Ke hoach Dich vu Ca nhan (ISP) la danh gia lam sang bat buoc de xac dinh muc do cham soc cua thanh vien
            va xin phe duyet tu Chuong trinh Cham soc Quan ly (MCP). Connections can biet nguoi lien he phu hop de xem
            ghi chu lam sang va dieu phoi ISP (thuong la nhan vien xa hoi SNF hoac dieu phoi vien cham soc, khong phai PCP).
          </p>
        </div>

        <div className="p-4 print:p-6 border print:border-black">
          <h3 className="text-lg font-semibold text-gray-900 print:text-black mb-4">
            Cac chuong trinh quan ly cham soc chung toi hop tac
          </h3>
          <p className="text-sm print:text-xs text-gray-700 print:text-black mb-4">
            Connections hien co hop dong voi <strong>Kaiser</strong> cho dich vu
            CS Chuyen tiep Co so Song ho tro (ALFT). Neu muon lam viec voi Connections, ban can tham gia Kaiser.
          </p>
          <div className="grid grid-cols-1 gap-4">
            <div className="p-4 print:p-4 border print:border-black">
              <h4 className="font-semibold text-gray-900 print:text-black">Kaiser</h4>
              <p className="text-sm print:text-xs text-gray-700 print:text-black">
                Phuc vu thanh vien tai nhieu quận o California, bao gom <strong>Los Angeles</strong>, <strong>Sacramento</strong>,
                <strong> Riverside</strong>, <strong>San Bernardino</strong>, <strong>Ventura</strong>, <strong>San Diego</strong>
                va <strong>Orange</strong>, cung nhu cac quận khac trong tieu bang.
              </p>
            </div>
          </div>
        </div>

        <div className="p-4 print:p-6 border print:border-black">
          <h3 className="text-lg font-semibold text-gray-900 print:text-black mb-4">
            Chuyen sang Kaiser
          </h3>
          <div className="space-y-3 text-sm print:text-xs text-gray-700 print:text-black">
            <p>Neu ban dang o chuong trinh Medi-Cal quan ly khac va muon lam viec voi Connections, ban can doi chuong trinh.</p>
            <p>Tai California, thanh vien Medi-Cal co the thay doi MCP bat cu luc nao. Thay doi co hieu luc vao dau thang tiep theo.</p>
            <p>Ban co the doi chuong trinh bang cach lien he California Health Care Options theo so 1-800-430-4263.</p>
          </div>
        </div>

        <div className="p-4 print:p-6 border print:border-black">
          <h3 className="text-lg font-semibold text-gray-900 print:text-black mb-4">
            Chuyen huong Co so Dieu duong Chuyen mon (SNF) va Chuyen tiep Co so Dieu duong Chuyen mon (SNF)
          </h3>
          <div className="space-y-3 text-sm print:text-xs text-gray-700 print:text-black">
            <p>Chuyen huong SNF va chuyen tiep SNF deu giup thanh vien chuyen sang song ho tro, RCFE hoac ARF. Su khac biet la thanh vien dang den tu dau.</p>
            <p><strong>Chuyen tiep SNF:</strong> Chuyen tiep SNF danh cho thanh vien chuyen tu co so dieu duong chuyen mon sang song ho tro. Thanh vien da o SNF it nhat 60 ngay lien tuc. Nhung ngay do co the gom ngay Medicare va Medi-Cal, ke ca di lai giua SNF va benh vien. Thanh vien moi xuat vien tu SNF sau ky o 60 ngay do cung duoc xem la chuyen tiep SNF.</p>
            <p><strong>Chuyen huong SNF:</strong> Chuyen huong SNF danh cho thanh vien chuyen sang song ho tro tu nha, benh vien, song ho tro, hoac moi truong cong dong khac.</p>
            <ul className="list-disc pl-5 space-y-1">
              <li>Muon tiep tuc song trong cong dong; va</li>
              <li>Co the song an toan tai RCFE voi ho tro phu hop va hieu qua chi phi; va</li>
              <li>Hien dang o muc cham soc SNF can thiet ve y khoa, vi du can giup do dang ke trong sinh hoat hang ngay hoac co nguy co bi dua vao co so som, va dap ung tieu chi nhan dich vu tai RCFE hoac ARF.</li>
            </ul>
            <p>Neu khong co ho tro nay, thanh vien se can o SNF. Nam vien hoac phuc hoi SNF ngan han duoc xem la chuyen huong SNF khi thanh vien cung dap ung cac quy dinh chuyen huong.</p>
          </div>
        </div>

        <div className="p-4 print:p-6 border print:border-black">
          <h3 className="text-lg font-semibold text-gray-900 print:text-black mb-4">
            Dieu kien du dieu kien chuyen huong SNF
          </h3>
          <div className="space-y-3 text-sm print:text-xs text-gray-700 print:text-black">
            <p>Ke tu thang 1 nam 2027, tieu bang da ap dung dieu kien chat che hon cho chuyen huong SNF.</p>
            <p className="font-semibold">Quy dinh chat che hon ve ho tro cong dong va tai nha</p>
            <ul className="list-disc pl-5 space-y-1">
              <li>Het IHSS: Neu thanh vien song tai nha rieng hoac nha o tro cap, ho so gioi thieu phai ghi ro IHSS duoc chap thuan hoac co san khong the dap ung on dinh nhu cau ADL hoac IADL, khien viec o nha khong an toan.</li>
              <li>Thay doi hoan canh cho nguoi dang o ALF: Thanh vien dang o RCFE hoac ARF khong du dieu kien chi vi dat muc cham soc co so dieu duong. Doi ngu cham soc phai ghi nhan thay doi hoan canh hoac tinh trang y te moi khien thanh vien co nguy co vao SNF trong 90 ngay neu khong co tai tro ALFT.</li>
            </ul>
            <p className="font-semibold">Ho so lam sang chat che hon tu doi ngu cham soc</p>
            <ul className="list-disc pl-5 space-y-1">
              <li>Khong tu xac nhan nguy co: Nguy co vao SNF trong 90 ngay khong the chi dua tren yeu cau cua gia dinh hoac thanh vien. Nguy co phai duoc ghi trong ho so y te boi doi ngu cham soc cua thanh vien.</li>
              <li>Nam vien ngan han: Thanh vien dang nam vien cap tinh hoac phuc hoi SNF ngan han khong tu dong duoc xem la chuyen huong. Thanh vien van phai dap ung moi dieu kien nguy co chuyen huong cong dong, nhu cham soc tai nha that bai hoac suy giam chuc nang, de khong ap dung quy dinh 60 ngay o SNF, theo xac nhan cua doi ngu cham soc (vi du bac si).</li>
            </ul>
            <p>Moi ho so chuyen huong SNF phai co mau ghi nhan thay doi hoan canh hoac tinh trang y te. Chuyen gia cham soc, vi du bac si chinh hoac y ta hospice, phai hoan tat va ky mau nay. Gia dinh va quan tri RCFE hoac ARF khong duoc hoan tat mau nay.</p>
          </div>
        </div>

        <div className="p-4 print:p-6 border print:border-black">
          <h3 className="text-lg font-semibold text-gray-900 print:text-black mb-4">
            Cac loai hinh song ho tro (RCFE/ARF)
          </h3>
          <p className="text-sm print:text-xs text-gray-700 print:text-black mb-4">
            Song ho tro (RCFE/ARF) co nhieu quy mo khac nhau va moi noi co moi truong sinh hoat rieng.
            Connections se giup tim noi phu hop nhat voi nhu cau cua thanh vien:
          </p>
          <ul className="list-disc pl-5 space-y-2 text-sm print:text-xs text-gray-700 print:text-black">
            <li><strong>Co so nho, giong gia dinh:</strong> Thuong 4-6 giuong, ty le nhan su/nguoi o cao hon, cham soc ca nhan hon.</li>
            <li><strong>Co so lon, tinh cong dong:</strong> Thuong 100+ giuong, co khu an chung, nhieu hoat dong va co hoi giao tiep.</li>
          </ul>
        </div>

        <div className="p-4 print:p-6 border print:border-black">
          <h3 className="text-lg font-semibold text-gray-900 print:text-black mb-4">
            Medicare va Medi-Cal
          </h3>
          <p className="text-sm print:text-xs text-gray-700 print:text-black">
            Medicare la bao hiem suc khoe lien bang chu yeu cho nguoi tu 65 tuoi tro len. Medi-Cal la chuong trinh Medicaid cua California
            cho nguoi co thu nhap thap. CalAIM la mot quyen loi thuoc Medi-Cal.
          </p>
        </div>

        <div className="p-4 print:p-6 border print:border-black">
          <h3 className="text-lg font-semibold text-gray-900 print:text-black mb-4">
            Benefitscal.com
          </h3>
          <p className="text-sm print:text-xs text-gray-700 print:text-black mb-2">
            Cong thong tin mot cua de nop va xem cac quyen loi Medi-Cal, bao gom thong tin SOC va them dai dien duoc uy quyen/POA.
          </p>
          <p className="text-sm print:text-xs text-gray-700 print:text-black mt-2">
            Truy cap <a href="https://www.benefitscal.com" target="_blank" rel="noopener noreferrer" className="text-blue-600 print:text-blue-800 hover:underline">www.benefitscal.com</a> de kiem tra SOC hien tai va thong tin them.
          </p>
        </div>

        <div className="p-4 print:p-6 border print:border-black">
          <h3 className="text-lg font-semibold text-gray-900 print:text-black mb-4">
            Ke hoach dich vu ca nhan (ISP)
          </h3>
          <p className="text-sm print:text-xs text-gray-700 print:text-black">
            ISP la danh gia toan dien do doi ngu lam sang cua MCP thuc hien de xac dinh nhu cau cham soc va phe duyet tham gia chuong trinh.
            Danh gia ISP la buoc quan trong de duoc MCP chap thuan. ISP duoc thuc hien truc tiep boi MSW/RN cua Connections de xac dinh muc do cham soc thanh vien. Muc cham soc do Kaiser xac dinh.
          </p>
        </div>

        <div className="p-4 print:p-6 border print:border-black">
          <h3 className="text-lg font-semibold text-gray-900 print:text-black mb-4">
            Thoi gian xu ly CalAIM
          </h3>
          <p className="text-sm print:text-xs text-gray-700 print:text-black">
            Thoi gian xu ly Kaiser thuong la 4-8 tuan. Truong hop khan co the duoc uu tien neu co du ho so y te.
          </p>
        </div>

        <div className="p-4 print:p-6 bg-cyan-50 print:bg-white border print:border-black">
          <h3 className="text-lg font-semibold text-gray-900 print:text-black mb-4">
            Thanh toan Cham soc Ngoai nha Khong y te (NMOHC)
          </h3>
          <div className="space-y-3 text-sm print:text-xs text-gray-700 print:text-black">
            <p>NMOHC la khoan bo sung giup tang muc SSI hang thang khi thanh vien song tai co so song ho tro co giay phep thay vi nha rieng/can ho.</p>
            <p>Neu song tai RCFE, tieu bang cong nhan chi phi sinh hoat cao hon va dieu chinh muc chi tra tu muc &quot;doc lap&quot; sang muc NMOHC.</p>
            <p><strong>1. Xac nhan dieu kien tai chinh (kiem tra giay to)</strong></p>
            <ul className="list-disc pl-5 space-y-1">
              <li>Thu nhap: nam 2027, tong thu nhap &quot;tinh vao&quot; phai duoi $1,661.07/thang.</li>
              <li>Tai san: nam 2027, tai san tinh vao phai duoi $2,000 (ca nhan) hoac $3,000 (vo/chong).</li>
              <li>Luu y: thuong 1 xe hoi va nha chinh duoc loai tru khoi gioi han tai san.</li>
            </ul>
            <p><strong>2. Xac minh voi So An sinh Xa hoi (truoc khi chuyen)</strong></p>
            <ul className="list-disc pl-5 space-y-1">
              <li>Den van phong SSA de phong van ve hinh thuc cu tru.</li>
              <li>Thong bao ke hoach chuyen vao RCFE co giay phep.</li>
              <li>Yeu cau tinh lai muc SSI theo NMOHC nam 2027.</li>
            </ul>
          </div>
        </div>

        <div className="p-4 print:p-6 bg-yellow-50 print:bg-white border print:border-black">
          <h3 className="text-lg font-semibold text-gray-900 print:text-black mb-4">
            Thanh toan &quot;an o&quot; va &quot;song ho tro&quot;
          </h3>
          <div className="space-y-4 text-sm print:text-xs text-gray-700 print:text-black">
            <p>Thanh vien MCP chiu trach nhiem chi tra phan &quot;an o&quot; cho RCFE, con MCP chi tra phan &quot;song ho tro&quot;.</p>
            <p>Neu du dieu kien SSI/SSP va NMOHC 2027, muc chi tra SSI/SSP tang len $1,661.07; thanh vien thuong giu lai $186 cho chi phi ca nhan va RCFE nhan $1,475.07 cho phan an o.</p>
            <p>Neu khong du dieu kien NMOHC, thanh vien van co nghia vu dong gop an o, nhung muc co the linh hoat tuy RCFE va muc danh gia cham soc.</p>
            <p>Thanh vien khong co kha nang dong bat ky phan an o nao thuong se khong du dieu kien CS theo yeu cau chuong trinh.</p>
            <p>Viec RCFE tham gia CalAIM la tuy quyen tung co so; nhieu co so o khu vuc gia cao co the khong tham gia.</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <h4 className="font-semibold text-gray-900 print:text-black mb-2">Co SSI/SSP va NMOHC:</h4>
                <ul className="list-disc list-inside space-y-1">
                  <li>SSI/SSP tang len $1,661.07</li>
                  <li>Thanh vien giu lai $186 cho chi phi ca nhan</li>
                  <li>RCFE nhan $1,475.07 cho an o</li>
                  <li>Muc dong toi thieu: $1,475.07</li>
                </ul>
              </div>
              <div>
                <h4 className="font-semibold text-gray-900 print:text-black mb-2">Khong co NMOHC:</h4>
                <ul className="list-disc list-inside space-y-1">
                  <li>Van co nghia vu dong gop an o</li>
                  <li>Muc dong co the linh hoat</li>
                  <li>Phu thuoc RCFE va muc danh gia</li>
                  <li>Khong dong duoc = thuong khong du dieu kien</li>
                </ul>
              </div>
            </div>
          </div>
        </div>

        <div className="p-4 print:p-6 bg-red-50 print:bg-white border print:border-black">
          <h3 className="text-lg font-semibold text-gray-900 print:text-black mb-4">
            Quan trong: Phan dong gop chi phi (SOC)
          </h3>
          <div className="space-y-3 text-sm print:text-xs text-gray-700 print:text-black">
            <p>SOC giong nhu khoan khau tru hang thang cua Medi-Cal: so tien thanh vien co the phai tu chi tra truoc khi Medi-Cal bat dau thanh toan.</p>
            <p className="font-semibold text-red-700 print:text-black">
              Thanh vien khong the nop ho so CalAIM khi con SOC. Can giam SOC ve $0 truoc khi du dieu kien.
            </p>
            <p>
              De tim hieu cach giam SOC, truy cap <a href="https://canhr.org/understanding-the-share-of-cost-for-medi-cal/" target="_blank" rel="noopener noreferrer" className="text-blue-600 print:text-blue-800 hover:underline">https://canhr.org/understanding-the-share-of-cost-for-medi-cal/</a> hoac lien he nhan vien phu trach ho so.
            </p>
            <div className="mt-3 rounded border border-zinc-300 bg-white p-3">
              <h4 className="font-semibold text-gray-900 print:text-black">Chuong trinh Nguoi Khuyet Tat Di Lam 250% (WDP)</h4>
              <p className="mt-1">
                Nhieu nguoi cao tuoi va nguoi khuyet tat co thu nhap hang thang tren <strong>$1,856</strong> cho mot nguoi, hoac <strong>$2,510</strong> cho mot cap, se co SOC cao. Cac muc hien tai nay van ap dung den khi muc ngheo lien bang nam 2027 co hieu luc vao ngay 1 thang 4 nam 2027. Chuong trinh WDP 250% co the xoa khoan SOC do.
              </p>
              <ul className="mt-2 list-disc pl-5 space-y-1">
                <li><strong>Thu nhap duoc phep:</strong> thu nhap rong tinh vao phai duoi 250% muc ngheo lien bang, khoang <strong>$3,325</strong>/thang cho mot nguoi va <strong>$4,510</strong> cho mot cap, voi phi hang thang $0 va SOC $0. Cac muc nam 2026 nay van ap dung den het ngay 31 thang 3 nam 2027. DHCS ap dung muc ngheo nam 2027 cho chuong trinh nay vao ngay 1 thang 4 nam 2027. Muc tang chi phi sinh hoat An Sinh Xa Hoi nam 2027 khong duoc tinh cho dieu kien WDP den ngay do.</li>
                <li><strong>Viec lam:</strong> khong can viec toan thoi gian. Khong co so gio toi thieu hay muc luong toi thieu. Viec lam co the la giup ban be, hang xom hoac nguoi than.</li>
                <li><strong>Bao ve thu nhap:</strong> thu nhap khuyet tat, ke ca SSDI, khong duoc tinh. Thu nhap khong tu viec lam khac, nhu luong huu, phai duoi muc SSI/SSP song doc lap nam 2027 la <strong>$1,268.94</strong>.</li>
                <li><strong>Gioi han tai san:</strong> tai san tinh vao phai duoi <strong>$130,000</strong> cho mot nguoi va <strong>$195,000</strong> cho mot cap, it nhat den ngay 30 thang 6 nam 2027. Muc thap hon $21,000 / $31,000 duoc len lich khong som hon ngay 1 thang 7 nam 2027.</li>
              </ul>
              <p className="mt-2 font-semibold">Cach chuyen tu chuong trinh co SOC</p>
              <p>Khong can nop don Medi-Cal moi. Lam theo cac buoc sau voi van phong huyen:</p>
              <ol className="mt-1 list-decimal pl-5 space-y-1">
                <li><strong>Chuan bi bang chung viec lam.</strong> Phieu luong, ho so tu kinh doanh, hoac thu ky ten va ghi ngay cua ban be, hang xom hoac nguoi than neu ro cong viec va so tien da tra la du.</li>
                <li><strong>Xac nhan cac muc thu nhap va tai san o tren.</strong> Thu nhap rong tinh vao phai duoi muc 250% hien tai, thu nhap khong tu viec lam khac phai duoi $1,268.94, va tai san tinh vao phai duoi $130,000 cho mot nguoi.</li>
                <li><strong>Lien he nhan vien Medi-Cal cua huyen.</strong> Goi dien, vao BenefitsCal, hoac den van phong va noi: <strong>&quot;Toi bi khuyet tat, toi dang di lam, va toi muon duoc xet cho Chuong trinh Nguoi Khuyet Tat Di Lam 250% de xoa SOC cua toi.&quot;</strong></li>
                <li><strong>Nop bang chung viec lam.</strong> Tai len BenefitsCal, gui thu, hoac mang den van phong huyen. Neu can giup de huyen xu ly viec chuyen doi, goi Don vi Ho tro Chuong trinh WDP cua DHCS theo so (916) 445-9891.</li>
              </ol>
              <h4 className="mt-4 font-semibold text-gray-900 print:text-black">Cac chien luoc bo sung giam SOC</h4>
              <div className="mt-2 space-y-3">
                <div>
                  <p className="font-semibold">1. Dieu chinh &quot;thu nhap vuot muc&quot; cho an o</p>
                  <ul className="list-disc pl-5 space-y-1">
                    <li><strong>Tran SSI:</strong> nguoi nhan SSI co muc an o bi gioi han (khoang $1,475.07 nam 2027).</li>
                    <li><strong>Ngoai le khong-SSI:</strong> neu co thu nhap khac SSI, RCFE co the tinh muc co ban cong phi hop dong.</li>
                    <li><strong>Chien luoc:</strong> tang nghia vu an o trong hop dong (tru $186 chi phi ca nhan) co the giam thu nhap tinh SOC.</li>
                    <li><strong>Quy tac thuc te:</strong> dong khoang 90% thu nhap hang thang cho an o co the dua SOC ve 0; ap dung sau khi da chuyen vao co so song ho tro.</li>
                  </ul>
                </div>
                <div>
                  <p className="font-semibold">2. Mua bao hiem bo sung</p>
                  <ul className="list-disc pl-5 space-y-1">
                    <li>Phi bao hiem nha khoa/thi luc/suc khoe co the duoc huyen khau tru.</li>
                    <li>Dam bao phi Medicare Part B/D duoc nhan vien xet duyet ghi nhan day du. Phi Medicare Part B nam 2027 la $209.40.</li>
                  </ul>
                </div>
                <div>
                  <p className="font-semibold">3. Ap dung bao ve &quot;spousal impoverishment&quot; (HCBS)</p>
                  <ul className="list-disc pl-5 space-y-1">
                    <li><strong>Loai tru thu nhap vo/chong song trong cong dong:</strong> SOC dua tren thu nhap tinh vao cua nguoi nop don.</li>
                    <li><strong>MMMNA:</strong> neu thu nhap vo/chong trong cong dong thap hon <strong>$4,218</strong> (MMMNA 2027), co the phan bo thu nhap de dat muc nay. Muc tai san cua vo/chong trong cong dong nam 2027 la $168,720.</li>
                    <li><strong>Ket qua SOC:</strong> khi huyen ap dung dung quy dinh, SOC thuong giam manh va co the ve $0.</li>
                  </ul>
                </div>
              </div>
              <h4 className="mt-4 font-semibold text-gray-900 print:text-black">Tom tat ho so can nop</h4>
              <ul className="mt-1 list-disc pl-5 space-y-1">
                <li><strong>Hop dong nhap co so da chinh sua:</strong> the hien nghia vu dong gop an o.</li>
                <li><strong>Chung tu bao hiem:</strong> tai lieu phi bao hiem bo sung hang thang.</li>
              </ul>
            </div>
          </div>
        </div>

        <div className="p-4 print:p-6 border print:border-black">
          <h3 className="text-lg font-semibold text-gray-900 print:text-black mb-4">
            Bieu mau can nop theo lo trinh
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            <div className="p-4 print:p-4 border print:border-black">
              <h3 className="font-semibold text-gray-900 print:text-black mb-3">Lo trinh Chuyen huong SNF</h3>
              <p className="text-sm print:text-xs text-gray-700 print:text-black mb-3">
                <em>Danh cho thanh vien co nguy co vao SNF va muon chuyen thang sang song ho tro</em>
              </p>
              <ul className="list-disc list-inside space-y-1 text-sm print:text-xs text-gray-700 print:text-black">
                <li>Don tom tat thanh vien CS</li>
                {!DECLARATION_OF_ELIGIBILITY_MOTHBALLED ? <li>Tuyen bo dieu kien duyet ho so (PCP ky)</li> : null}
                <li>Danh sach thuoc hien tai</li>
                <li>Mien tru POA va giai tru trach nhiem</li>
                <li>Bieu mau quyen lua chon</li>
                <li>Bieu mau uy quyen HIPAA</li>
                <li>Mau 602 (don Medi-Cal)</li>
                <li>Cam ket chi phi an o (ghi ro thu nhap An sinh Xa hoi hang thang)</li>
                <li>Chung tu thu nhap (thu xac nhan An sinh Xa hoi hoac sao ke ngan hang 3 thang)</li>
              </ul>
            </div>

            <div className="p-4 print:p-4 border print:border-black">
              <h3 className="font-semibold text-gray-900 print:text-black mb-3">Lo trinh Chuyen tiep SNF</h3>
              <p className="text-sm print:text-xs text-gray-700 print:text-black mb-3">
                <em>Danh cho thanh vien dang o SNF va muon chuyen sang song ho tro</em>
              </p>
              <ul className="list-disc list-inside space-y-1 text-sm print:text-xs text-gray-700 print:text-black">
                <li>Don tom tat thanh vien CS</li>
                {!DECLARATION_OF_ELIGIBILITY_MOTHBALLED ? <li>Tuyen bo dieu kien duyet ho so (PCP ky)</li> : null}
                <li>Ho so nhap SNF</li>
                <li>Danh sach thuoc hien tai</li>
                <li>Mien tru POA va giai tru trach nhiem</li>
                <li>Bieu mau quyen lua chon</li>
                <li>Bieu mau uy quyen HIPAA</li>
                <li>Mau 602 (don Medi-Cal)</li>
                <li>Cam ket chi phi an o (ghi ro thu nhap An sinh Xa hoi hang thang)</li>
                <li>Chung tu thu nhap (thu xac nhan An sinh Xa hoi hoac sao ke ngan hang 3 thang)</li>
              </ul>
            </div>
          </div>

          <div className="mt-4 p-3 print:p-4 border print:border-black">
            <div className="space-y-2 text-sm print:text-xs text-gray-700 print:text-black">
              <p><strong>Cam ket chi phi an o:</strong> Bieu mau nay xac nhan thanh vien co nghia vu thanh toan phan an o cho RCFE. Thanh vien phai dien muc thu nhap An sinh Xa hoi hang thang.</p>
              <p><strong>Luu y:</strong> Co the duoc yeu cau bo sung tai lieu tuy theo tinh huong va yeu cau cua MCP.</p>
            </div>
          </div>
        </div>
      </div>
    </PrintableFormLayout>
  );
}
