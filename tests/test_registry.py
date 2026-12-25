import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))

from registry import MSG, interpret, parse_companies


DETAIL = """
<html><body>
<div class="search_list_item">
  <h1>河南锐思博尔科技有限公司</h1>
  <table>
    <tr><td>统一社会信用代码</td><td>91410100MA5GTEST01</td><td>法定代表人</td><td>王示例</td></tr>
    <tr><td>注册资本</td><td>500万元人民币</td><td>成立日期</td><td>2018-03-01</td></tr>
    <tr><td>核准日期</td><td>2024-06-18</td><td>登记状态</td><td>存续</td></tr>
    <tr><td>企业类型</td><td>有限责任公司</td><td>登记机关</td><td>郑州市市场监督管理局</td></tr>
    <tr><td>住所</td><td>郑州市高新区示例路1号</td><td>所属地区</td><td>河南郑州</td></tr>
    <tr><td>企业规模</td><td>小型</td><td>经营范围</td><td>软件开发；技术服务</td></tr>
  </table>
  <table>
    <tr><th>股东名称</th><th>持股比例</th></tr>
    <tr><td>王示例</td><td>60%</td></tr>
    <tr><td>李示例</td><td>40%</td></tr>
  </table>
  <table>
    <tr><th>姓名</th><th>职务</th></tr>
    <tr><td>王示例</td><td>执行董事</td></tr>
    <tr><td>赵示例</td><td>监事</td></tr>
  </table>
</div>
</body></html>
"""


class RegistryParseTest(unittest.TestCase):
    def test_detail_fields_shareholders_and_personnel(self):
        company = parse_companies(DETAIL)[0]
        self.assertEqual(company["name"], "河南锐思博尔科技有限公司")
        self.assertEqual(company["credit_code"], "91410100MA5GTEST01")
        self.assertEqual(company["legal_person"], "王示例")
        self.assertEqual(company["reg_capital"], "500万元人民币")
        self.assertEqual(company["established"], "2018-03-01")
        self.assertEqual(company["approved"], "2024-06-18")
        self.assertEqual(company["status"], "存续")
        self.assertEqual(company["ent_type"], "有限责任公司")
        self.assertEqual(company["reg_authority"], "郑州市市场监督管理局")
        self.assertEqual(company["address"], "郑州市高新区示例路1号")
        self.assertEqual(company["region"], "河南郑州")
        self.assertEqual(company["scope"], "软件开发；技术服务")
        self.assertEqual(company["tags"], ["小型"])
        self.assertEqual(company["shareholders"], [
            {"name": "王示例", "ratio": "60%"},
            {"name": "李示例", "ratio": "40%"},
        ])
        self.assertEqual(company["personnel"], [
            {"name": "王示例", "title": "执行董事"},
            {"name": "赵示例", "title": "监事"},
        ])

    def test_missing_scope_stays_empty(self):
        html = DETAIL.replace("<td>经营范围</td><td>软件开发；技术服务</td>", "<td></td><td></td>")
        company = parse_companies(html)[0]
        self.assertEqual(company["scope"], "")
        self.assertNotIn("暂无", company["scope"])

    def test_blocked_response_does_not_invent_a_company(self):
        body = "当前IP请求异常，请更换IP地址进行访问"
        payload = interpret("深圳市共时科技有限公司", [{
            "status": 403, "body": body, "url": "https://www.gsxt.gov.cn/", "error": ""
        }])
        self.assertFalse(payload["ok"])
        self.assertEqual(payload["code"], "blocked")
        self.assertEqual(payload["message"], MSG["blocked"])
        self.assertEqual(payload["results"], [])

    def test_captcha_and_timeout_messages(self):
        captcha = interpret("深圳市共时科技有限公司", [{
            "status": 200,
            "body": "<html>国家企业信用信息公示系统 请完成验证码</html>",
            "url": "https://www.gsxt.gov.cn/",
            "error": "",
        }])
        self.assertEqual(captcha["code"], "captcha")
        self.assertIn("验证码", captcha["message"])
        timeout = interpret("深圳市共时科技有限公司", [{
            "status": 0, "body": "", "url": "https://www.gsxt.gov.cn/", "error": "timeout"
        }])
        self.assertEqual(timeout["code"], "timeout")
        self.assertIn("没有在时限内响应", timeout["message"])

    def test_short_query(self):
        payload = interpret("深", [])
        self.assertEqual(payload["code"], "bad_query")
        self.assertEqual(payload["results"], [])


if __name__ == "__main__":
    unittest.main()
