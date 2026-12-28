import argparse
import json
import os
import re
import subprocess
import sys
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path

import requests
from google.oauth2 import service_account
from google.auth.transport.requests import Request as GoogleAuthRequest

DEFAULT_TARGETS = [
    ("ADN-187", "1muOzZcFPq687kYJKeWcFp8U0j62hbDgt"),
    ("ADN-807", "1VP5sgs65u8Ss166zAyBKYSxkEeo067sD"),
    ("CAWD-931", "1hp0igmUSeGTDHYFl9Fc6gDxGM7s8_PKt"),
    ("JUR-857", "1xwRAGDQHiy_x3ShBHGtprTWtQaYNUOTO"),
    ("MIDE-307", "1QKnVjt2ogVrKXZEYoEsmzzSEZ0gOO-6O"),
    ("MIDV-530", "1BZNuuEXfnK5JMGjPJ6qxmjb0OrccJFYm"),
    ("MIKR-074", "1vQfzqrecfbILrhWBhm-ZWxnilujkrqfm"),
    ("MIKR-096", "1_zw6dUMe__rlIfYycxn7ah4Nw5A4P_SF"),
    ("MIKR-130", "1t_N_hLy7lUD8VnPIqtfBAGdnx5LL9EVF"),
    ("SNIS-488", "12su0HpYIalDQzAFiZ1tAeKcngnRPIq2l"),
    ("SNIS-872", "1VYMLcQ0ob-tq4-VZT6x7ABVhfjgGkVAR"),
    ("SNOS-424", "1jeEwxIT_hhCbkwONncz8Z2b0WMQ-uWTM"),
    ("SSNI-865", "1_7v5UzciamLWP5Cw0LkutDZDMaBx4WPa"),
    ("STARS-896", "1JZIMxx8dDt1vonkKiqmCLcbKRxXjMzNP"),
    ("ABF-017", "1jMXyZ7UdyNflGBd6pc8So5Gn5ADQcyjC"),
    ("ATID-327", "1dmHFBj9a6_NgZeZKXBPxr6zLuaqcS-Lf"),
    ("IPX-534", "1PYZNUlUaJiKkZWTDRZQHXQaLhoTuCqjo"),
    ("MIDA-278", "1WoaD4XQa0UwQStPTolxOSXuQfC-QswOv"),
    ("MIDV-400", "1oVEC_K5LLd1ImyY6szQGP4a5aq4Do8zS"),
    ("MIDV-850", "1dWSy1XDBcrEElKLn1PHu1vl1Kkv-mK7R"),
    ("MIDV-999", "1oBX2gYQKPd9jkFHTcEi5BOOdgPZz4_rC"),
    ("SNIS-776", "1-9KdzhmN5qmw6kG0unZcP3UUt07PsTk-"),
    ("MIDA-823", "19qBqi1xfw7NuNrEvIMvegxfIkruuxjxT"),
    ("MIDV-057", "1Miv_N5xGvgBftxoTCVYfFTb2GS3XaCCj"),
    ("SONE-308", "1L0apFk1zM4pbcW5HZ-Jz50DOoIrgI9OX"),
    ("STARS-947", "16U4ekK1KOL8x760gno06tci1WNZxHmIP"),
    ("EBOD-531", "1BSX2QpxlIvvLxcxtulugJduVeUnqzIgS"),
    ("IPX-528", "1qas1EUDQEo4ojXutGy2V-mir_W5fX3wc"),
    ("IPX-776", "1Czm_HXVAGPl_6-Ylz2f7yVH2rE0lj6m0"),
    ("IPZ-127", "13nlcKbf57DNIHpkxLIa_Fsjfj2lmNXSG"),
    ("MIAB-317", "1AxXe6gBpUTBJwfVcQYL_dmAiyPCaC-bh"),
    ("MIDV-786", "1F0rS1XuCHJf_5yYr0SYYlnFdlgz1tpqx"),
    ("MIKR-031", "1Lx931q2CgfyBPcjxB2_n3XcSFzTByAbS"),
    ("SNOS-334", "1GAEDspQn-6DtWjRRP9dYX2ep6DYMe8TH"),
    ("SSIS-158", "1x62-f2KBQWMceU7OA2jQjVO4apFnQY66"),
    ("SSIS-586", "1QYsKbmjuh8zgD5F_WdqI8ugPv1gbj9TN"),
    ("SSPD-157", "1YhGxEc7xjjk9_f_HwR1CIC-GTTkAbDfH"),
    ("STARS-804", "13Svl-pVguG7m9Ll55KZznOfgcB_jWQsh"),
    ("START-135", "1HmsZFpDTJzIQ5C9vZl_ikn7NT7YILzlH"),
    ("IPX-493", "1wFS-4uy4j5GMaguX3eNh5vz1sPV6FdU1"),
    ("IPX-867", "1_1yOtVpRuJryq1sAKXQ3gEysJdOs5pY7"),
    ("MIDV-140", "1_mKcWYr7VvYoIxreGXwb3ksfocYSadF8"),
    ("PRED-483", "1EoNx2Cm3ddpwnRTVpvUAcKOP6h2f-zPW"),
    ("SHKD-744", "1LvlwaXQQYEFEJW2S_PfUf9qwvBp3dbt2"),
    ("SONE-705", "1IXQs-n3azM948Yn6-J0JhhbwlR5hQJ6C"),
    ("SONE-948", "1KjKa8i3myT44lTnpzwc-ei9evQjJPqo9"),
    ("START-415", "1H9Tnisx7PgcuNUvfBUQ2e1DaC6duhwyt"),
    ("SSIS-352", "1niztq9ivO7_1fHSui_XcnWyvQFlRUwOq"),
    ("SNIS-645", "18dxKt6S8zgXpZM9OIDYc71o_qR_QQC0o"),
    ("MIDV-639", "1cWThloGUdhqSVXER2W0hNHKXv_9ooNzZ"),
    ("SSIS-280", "14xpbj5xIGT-IcTo0P-nSzB85o7oTE64Y"),
    ("START-463", "1LSMySfXCHX4K3o3CepxHx40KYmQvhD4O"),
    ("SSIS-468", "1gvAYj54f-h8ryal8L00N7jR_WR9ytR3Q"),
    ("SSIS-698", "18YPsqi-TZ-YIPUFa4agAcwCsF7zWocms"),
    ("SSNI-989", "1_3RqNHIdUmFcyQCI_-ak_X2fuHGsdmki"),
    ("SSNI-888", "1Sdm-5smnKzvDd0hXb112XNhqUlhVVbAf"),
    ("SSNI-780", "1zInCm2xb_9RrGxnncDB0Pu0UsXOoR9Ov"),
    ("SSNI-730", "1lg1HgDvC5IIYdkUuYeiiPlCJKX7d80LN"),
    ("SSNI-674", "1j9ZvFKilDgnAx7RcEwoSYTGvT2v0aea3"),
    ("SSIS-795", "17mnhVimduP4kePHg5IeR9RsJ5x3Yamjt"),
    ("SSNI-229", "1YHBMhm8D2PXWga1uU3W2x7btdG6eNIu6"),
    ("SSNI-254", "1dOBRwsNwchrZSgptVt71g0bCgKozaz_w"),
    ("SSNI-279", "1xdKOx9CQsLkbZvJnPWarzZe7th0q9L8D"),
    ("SSNI-322", "1c3ZI2zCpErq8wBhRVB96PAKt4jD7d4oI"),
    ("SSNI-452", "1OKlIufuOLbl4W4piHS1uhx9qOkb4-tWa"),
    ("SSNI-473", "1n1SzUfEUpGxhtN1l5rXRGiAfGXQt2eIK"),
    ("SSNI-152", "1THhiCjAEnswVGQeYM_VqYQqs9dPG5ZhK"),
    ("MIDV-580", "1rii00wYuNmywenHoGmrJaRprwLCZTDQ_"),
    ("SSNI-644", "1HP_dGW6Lj_Lx5Dwt9YX-zJN8uf8Z99D3"),
    ("MIDV-372", "1GY6PxytgcK6MlCFfdqVc6A2rK5cfp6SC"),
    ("MIDV-925", "1axbq2cfKOXVrf6YBT7DuOTpuz3lrXrNF"),
    ("MIDA-634", "1mW6xZ06SmNNCO1Z6KIpzc2-zB-GTQANz"),
    ("SSNI-802", "1mwwBJP0EKWHOkgahNaRRlMcbB93oCF4r"),
    ("MIDV-640", "1QSR0ii_WgaktSbJqU8caKQoz00fTb903"),
    ("MIDA-479", "1aSsXfwnU_ukczJ1PwYLEcHa2hWrO7lt9"),
    ("MIDA-746", "1UkzluR1dD1uVBR2hQDzvOdIZGOvyBhjw"),
    ("MIDA-008", "1VmkrjB-2cy-vI7iuLqevCD5A8CCCWJAl"),
    ("MIDA-241", "1i3a5s4WcPWkb_qjQvd7wqCUyy2gc1LD-"),
    ("MIDA-598", "1GdIpgvoUNTXHjiJq8LJNBOToQmju4VpF"),
    ("SSNI-963", "1IR_jwgJxBY_ROvcyKY-oUJsFYGjp4p7t"),
    ("SSNI-618", "1xmZkURiGmLWxr8Xp7hJQ2jZjVRwibEwQ"),
    ("SSIS-834", "1gumJMq48nnE0YAJBcgygrwwbwt98mGYg"),
    ("SSIS-392", "1z3fddeTclImGZsUXFPtCptC6HihpnNva"),
    ("MIDA-200", "11lYkV__Um_EgtDLf0rSDICCuTy8waRkA"),
    ("TEK-071", "1vWTRk0vjj8P6XS4Xadnr4WecMaC4ax0O"),
    ("MIMK-288", "18zLurnAhi4Xce3Js0XYD3_OPls50x9Ji"),
    ("SSIS-116", "1Y9V0WQ_ee_h8rqSPAG4rccfbLUppBIe1"),
    ("MIHD-002", "1LW_fjwN9BSMvaZuG50wKE5GpDX313Y_S"),
    ("MIDV-890", "1PatmlUl4vzO1pLyJGdSV8J7FTZAKAil_"),
    ("MIDV-611", "1JQw09HsVtBE3W1oxEoc5nr8jOWF7i3YT"),
    ("MIDV-402", "17ws223sfEakoIZUCrWY1Q1Dd4R7j7L6L"),
    ("MIDV-324", "1zP_AxEk2gW1N2zNSqxk9YPe6pZLasTE3"),
    ("MIDA-859", "1RrM1603zHomoSqUBzSCQ4sPJURUfySyc"),
    ("MIDA-368", "1p9vDnI8GmEUxopyOKouPkmt92v2S_4U2"),
    ("MIDV-518", "1lvbO8kVH9PBDlsc868-dUrCw6Yw7-Eyx"),
    ("MIDV-822", "1QcO2TUGixurvvd_gmdc0Ja7lDYeQpNxf"),
    ("MIDV-791", "1snoy9vYH4xvbimSmSGT8-LhMTUZgN6fN"),
    ("MIDA-161", "1wqh_iT8PV8T9gIAYZL7a4QwxFAW-0jsl"),
    ("MIAA-664", "1ciVMPhfRT7Xt7J_9QgxyzNLd_uI98EEs"),
    ("SSIS-287", "1tSVj5kGCHkIQqV9uZ_Hk-Z-reDPZc1ld"),
    ("HMN-091", "1sKd_mUc8I2Tl5KiaiHlroHGPQ1pMlL3c"),
    ("DASD-430", "1pzsye1ZPD_GTqkToW_lyi2OpJemi-8EI"),
    ("HMN-459", "1Jlt-Wx2VkqZVMRJ1hpJObBm-ycBuJo-G"),
    ("DASS-482", "1WB9tViVljcdzDSHQZx0NuRsePso1_yvt"),
    ("DASS-374", "1c6zS01vvPtbZEw8tzo0Ng8wZtN0vtFu1"),
    ("DASS-092", "1-f6M--p8uaf204_fGg3qLbAkY35jWWmJ"),
    ("CJOD-197", "1W33OhkBWzB7EmZ6OeWKm7fivjcQ8SCco"),
    ("DASD-606", "1z3Ay_ebYsofiArRt_AGpFIJY2Vt58rat"),
    ("DVAJ-434", "1dGqkPSKW6edo8o85UvQH4Hs-mxe8wPmC"),
    ("SVDVD-677", "1jjfMbXGp2SALEkrbUGOIrgmkJkfRWEw2"),
    ("MIAA-012", "1stGgkU1g3WC5eojZa1_wlEsBtrRezXtt"),
    ("ADN-641", "1_jQnEE2BqQtXFakgndd8sJNQeCvqDPEQ"),
    ("ADN-732", "1vo_2qlPRViZF6_qH-TwgdVf6TnFGod0U"),
    ("ADN-738", "148cAUmuErSCnZdgqlST6_dqDIJxxStlm"),
    ("ADN-764", "1ATPswieCR61bh3lx39hcmxIagxpyNk6c"),
    ("ADN-789", "15Dj0wId38IZHPUXN_kloLdkvU3eNxVLc"),
    ("ADN-804", "1uaAIx5VoyTZK4F8Q9YhsyRX-1RGRocGW"),
    ("ATID-566", "1g02s4uZvoSYybnEoVhCU8R9KIK0Jy0HK"),
    ("ADN-396", "1g2ljO2aNnfENZUt7Y8tqHf170_Tm8U_W"),
    ("DSOD-125", "14iL_UiOSZUiD6lZs5E8Kyp_KDF6ZoB0o"),
    ("ADN-773", "1SYeNBGISipitFvKE2wGe829BpbM_SdDO"),
    ("WAAA-576", "1SHTmsWX1hsi6g9ww3ajHPMQDDqJScLlL"),
    ("ADN-516", "1nqtEtsaHFfa3DtvL_B8Y1HdO9VZTseRn"),
    ("ATID-664", "1kE2Yc1KH9f6aLPf7PMOdktARye4FrU6h"),
    ("ADN-550", "12rD0uSyvIV3jRSSj5BveVY6jhcWG0qNd"),
    ("SAME-013", "1bXVEHFKGSixzN3-od-tzE9Jj1CfQgJXa"),
    ("PRED-516", "15KvOHZ3D13VNS9gsxu3Q_XUui241zSPg"),
    ("ADN-591", "1EmBQWbkGNlp46kLaTGsDcGZ3Nzmkisrb"),
    ("IPX-605", "1N4KwRgul_jVIy1Mk7nQGF4wXot8rkur1"),
    ("IPX-589", "1mEvgzlewEUKoA5Lo2OOEdLAb7oCKBBfO"),
    ("DASS-891", "1pj9I6wchPu46BmBOHFmc0HoT876IxGsR"),
    ("MIZD-304", "1q9zgFJCCSFxi_53TAlMMqARDCl-0B1dx"),
    ("MIMK-276", "15uS5MkQ_queNBpziAi3I4_C6aZRJnwsJ"),
    ("MIDA-037", "1d8xPU1ye5tl2CGLsA7YhasqBSvyDRKc4"),
    ("MREC-013", "1BXwuwpOKtwGD8XtBcPcVG-WVzSDtzeH1"),
    ("MIDV-103", "1ilHPHyMOWlrECOy-H2ZhqU3kuR6goCDV"),
    ("MIDV-045", "1JL3jDubXv4cVC-N76f4xv-qt-CubRQEA"),
    ("MIDA-853", "11MeGhNciaPZCWgEvROiTImBx-xXWiYzh"),
    ("MIAE-337", "15UC6qyVl1S-oI2IU1fHcgdjBvoSUIGrA"),
    ("JUY-894", "1KTAfs2KZehUQnLR4ohev6iDD1tg321mj"),
    ("MIDA-356", "10IQzi1FxRJBeOer_CE8Cs1LMVRK68W0B"),
    ("JUL-672", "18_35zSvu1uA3hdXVJlWCgcl3NEZ4s4Es"),
    ("JUL-568", "1vocmG_TYpxOnBQHjvvaUrLJw0owAP_B1"),
    ("JUQ-201", "1K74eKyxVegaPPufr8ptlb_c7MmO0oKAx"),
    ("JUL-388", "1h5eGy_CEqLa5JwoOO-l7k3y5ESfbbyAC"),
    ("DASD-428", "1ajwlbHQqoDQl7t_xmz7E-meFPaWw1AiX"),
    ("ACHJ-005", "1PYkQK-8XbaPTIs_R0-AK8cc7sprd0McC"),
    ("JUL-364", "1gZpPeDpm_XRQmVl41XsRq2o6vbNBiGsy"),
    ("JUL-185", "1Y43PkjEBZSvgyxye6BxAOYX2M1dgkpPG"),
    ("HZGD-083", "16kiDhfP7hXzIFhFJ_5q61uf2aKm3lWg7"),
    ("SNOS-482", "1h3nIdthCcnUrKabFqoOWfxSsF7cByNjY"),
    ("SNOS-434", "1UjMKAb1CD1B0ztyStet9pY8FkpcRXjgz"),
    ("ADN-115", "1-MrAkpMIgrcgXJjgx1MljG8kNajS6V9m"),
    ("SSPD-150", "1FKcUqB-lnTwFwa52PcwwBRC6WLeAR_dB"),
    ("SSPD-152", "1NhKrKTzOxByNzqwFf9xLk3ciNrc4nkTT"),
    ("ADN-203", "1hBDpp8xP4LxgE4-sfzV9g0AfqPTpIYiN"),
    ("SHKD-808", "1tO3E1EAPgKvr6JbS6UWAOYafoVVxkZB-"),
    ("SDSI-012", "1pM-ADPNe3UJXtySxwYpLYvgHinRKRvQH"),
    ("ADN-211", "1N2n5SeeUR7cgGn4THNsop7jFwaBMa_AE"),
    ("SHKD-801", "1OTmPA293gTvSwIhZtd6ywV0wGZqIjhcS"),
    ("ADN-106", "1cszCopHBEWlDBNtX-e59GDBcMaemTZB5"),
    ("ADN-140", "1PYZkVR28T-LfFCLEOvOxYyl4rFJmQ4FB"),
    ("SHKD-737", "1DPbmUIq8MDohlOdPHN1Ktq4KHqRdWGTp"),
    ("SHKD-713", "1j7Q9AIrluG7YLJLYDZj9seRr9qzZNa00"),
    ("RBD-772", "1gM1MrR_4aaAg_xNDa54hUegKgllz1sXm"),
    ("SDSI-040", "1_kpbyqPl19T3ybi7wNV5B4yVCxXrEWat"),
    ("SSPD-144", "1eBd-p9c1orcG7DNZmH6ZJVeVZAKGVr9S"),
    ("ADN-144", "1Y5Yfuf7HBakkgOPm_tYpXAHD9ZTT3zeC"),
    ("RBD-776", "1sz5Rmr_KdjPdxHQ44GnexbtLAF4q0KPR"),
    ("ADN-151", "1T6yCdhSDirh0nCYzv09cF7vziPoyjIew"),
    ("BF-528", "1YJ5svq1qKlVyZSe_tyVdsduBf_nvWh-A"),
    ("RBD-805", "1WRy6VArve2jXm-BeCsQYK5F3JTj6ingr"),
    ("BF-542", "12_tNuIRZ7BgInOQep4Vd9P86XPNJb9KO"),
    ("RBD-826", "1_HDW2KY6Nd36NJHH6ZuHr9Fm8rpx42zj"),
    ("ADN-162", "1XGw8lOz0eemejFvs2xi5plQZfwzRwK7S"),
    ("SSPD-149", "1Jn5dsjKvmEOtTDNlOpiLGbHVr4McuKUC"),
    ("BF-549", "1MmxZi6NpYyjR-hzPgfFmmrQLDKZ-ch5x"),
    ("ADN-165", "1zCg2XnXpJpGKeVknR3IqVEjBNP5Ld-HB"),
    ("JBD-240", "174sYBzAWfhgXMATbC2rKCeRTSapdj9ld"),
    ("ADN-179", "1v2g723XcNth3m-JpxuL1zNmTfbTR4fh6"),
    ("RBD-827", "1InMYbwIgwPFF6qlJcGSLeva2sNP9lV7D"),
    ("SDSI-004", "1cxC9XPcXTE_IKxdua_PDEFwpvYljhWW4"),
    ("BF-557", "1RrvPUVckPZqPLADBnor6oHiBmR6bVEUr"),
    ("ADN-216", "1dIkt0m29e2BPwzeYqXjeTMk-mgaspiCh"),
    ("RBD-867", "1aPfR8N0_Y3RJ6szdB-v3NRvXDTMyheeS"),
    ("SDSI-016", "1C02BeI26wR5wYS38xFj1JrGne0VgaC0V"),
    ("SDSI-019", "1Cy-VpM1PKRn8p-XQ6i2U63-4MzdZ_Lvb"),
    ("SDSI-008", "151sAEZWf8A5j4moEU2_xp6KcJGt_ahVt"),
    ("BF-567", "1zvpl2C50_x4Zm7DOM74PBBGOp2y8hVoq"),
    ("ADN-219", "1GdNy_GyRQmTotgtcEEdcnfsrvRuGtQBI"),
    ("SSPD-137", "1-fi6-kccLGcHzr8PpsPdbWxdan5jYF6F"),
    ("RBD-916", "1ZQVC0upwwPFwTGIazSAwxPHJ9Ye4pvzO"),
    ("BF-534", "1wXIJjPDa1Jf1_zCOmHrqsVUsgtXV97oe"),
    ("IPX-287", "1iL8e76RVAs3eBvqoUCae8vVeL4pcmWBk"),
    ("ATID-274", "1Zapv_ZHPisSDvJrv9zvPxuu9jakcjN0B"),
    ("SSPD-155", "1xibk1DYaTA_JIypgyrMPLdbVzi0mpibi"),
    ("IPX-461", "1FuGWf01Rbm_XNyShDEvO_ME7-pUETjt3"),
    ("ATID-401", "1HzdRS_Ok_CvxWnPaiTxCdbAntk-XRYrF"),
    ("SHKD-819", "17bH8GgcS_mZfMDyMPBI94uUXyfc9mj3O"),
    ("ADN-157", "1sT2dkl4F1W-WjsCUPHoju4WoXD95sTTO"),
    ("MEYD-286", "18er40_jvkCLKC9XZw9dQs5ssc9-i0cxu"),
    ("ATID-284", "1FaNAh-KFLYuaWJZQ2XDyzVdnto_2sZK7"),
    ("SSPD-142", "1wI6laotL4qxpWQBMvr18vAMwBGR2GDx2"),
    ("MEYD-280", "1rAC5GIFIbl2ZrmNEXTQZOLxGTzerAiFL"),
    ("ADN-110", "1oxXNYM2gbEhI5S8Jrf7Fxdk_6rnRWiwY"),
    ("IPX-248", "1oQIxboAa6Z1hABny-2MPFqhKUWqFFP_W"),
    ("IPZZ-353", "1H9oe9Rz3ye1U3VUH5VzgHAS7gbUMwu_s"),
    ("FSDSS-627", "1xhV66i4lU-jI3Dr3J3S85D-g8XcGVCfR"),
    ("IPX-365", "1Sid1kPRLeawJLDDg4Up8fpZXsUJHiwmJ"),
    ("IPX-596", "1F-EJUE__V2Hp1ADREDYG4LcFnO7c3aql"),
    ("IPX-641", "1mVf_Um-CPRwJHEUxr3iuUXf_t7BKoULZ"),
    ("IPX-658", "1sqf14Fi5aod9qFOy9R1JpzBrX2XUrups"),
    ("IPX-706", "1TFVfHzwd10gOUsox6qwHqc-zAYNZzIld"),
    ("IPX-724", "1eQPUgNiBPfo-vM97ZzRzy7nCMYjEcmN-"),
    ("IPX-742", "1niDbIytpAZH4KUsGxHLDb9ekCxRL-eDo"),
    ("IPX-758", "1sYws4UDfrMRikIJZPXzSxRcJwoZhQUkq"),
    ("IPX-831", "1L6oSgRs2NCcsbC5Zb7XpHBK1IwalfQfX"),
    ("IPX-850", "1OKKLzB5GYeP_NKS-8DENciP0QbNAJ6AS"),
    ("IPZZ-170", "1h0Tj3BpLcQvmXxZeCCG5LJpbukjO0Id2"),
    ("IPX-627", "1CE_Ypef7GYMaZwqiZtBEEpgTDwlLrEnI"),
    ("IPX-580", "1GOzxkHR9kmy_4gxxkj8I9PGZv0BhCc00"),
    ("IPX-564", "1ZUPgCygkvhryDpLk4iix-VnfBqZwEd24"),
    ("IPX-515", "1I6TT-0wZ3kfNaRlWCCkzcFzGieAFmas9"),
    ("IPX-451", "1j_KI55kT3-ZejXCA_5zBgz-6se4Vr1-7"),
    ("IPX-398", "1YPjeD-RboOprJPbidoBn48yeq1QmpfWi"),
    ("IPX-352", "1fJ8edGAfDfjvWBz25VvZyHVGd9Syfk5t"),
    ("IPX-320", "19boNiw3EmLJHRQx7YF1ooCr2MGLYsbhm"),
    ("IPX-305", "1kn3xLbg7veX6laGpAquWT6Y12SCBFCIM"),
    ("IPX-291", "1839MjZYVngB6DDPfBovdYocNCDkZEXCJ"),
    ("IPZZ-261", "1ifzK5bCLpeeGClSjf3Hz4ot4FgBctIZV"),
    ("IPZZ-281", "1QMZL00UkdXqM-Hh-1i4Hi2HzY4LQAjrS"),
    ("IPZZ-308", "1bVHWF8gTtF1awyAo8E2MFB5Nl_vYVErR"),
    ("IPZZ-376", "1LZ5lGbO8Cv4mRlbIWyo8y_BXQ6VyOZn6"),
    ("IPZZ-991", "1JMVBXUwMWftNMjnXv8wmh65k3u44IIfM"),
    ("IPX-278", "1QInj2XqTFeRoQ54KHH2xTwMdzNWX0yu9"),
    ("IPZZ-961", "1PeF9bFybii8rTil6IXhXwa7k2aKDEcBX"),
    ("IPZZ-396", "17JeHaEy60og9tksZRJQcdq6fEAPSTwfX"),
    ("IPZZ-932", "19OdyIg-thMqSa9PihCh31jQ3NdDJTEjp"),
    ("IPZZ-703", "1Qrok6oCrpdjxknZ9EFHEIw4cfmmDkrYi"),
    ("IPZZ-655", "1ex8DaaRNKxDgMARWa17XBP7DKpoQGRMn"),
    ("IPZZ-778", "1Rb5TrdGvwxRAxAZxM9Yxr1xq2l5lmjus"),
    ("IPZZ-508", "1yDPX9T8k_4txz1JscK1sAT4NZsTloyX2"),
    ("IPZZ-456", "1YL3-WxnBl7u4xR6XxRrFtkY5PGZePA1u"),
    ("IPZZ-802", "1rYTcj4wCxVf3HnCXsPLy-1oK9TztuY_N"),
    ("PFES-065", "1T1E-JxOBgDG9N_MPC4usUTeH4LOQoDO2"),
    ("IPZZ-415", "1jBieIJdYSgFtw5fF9k6pvvkdIkAXRzPO"),
    ("IPX-484", "1w85S6KxvQZTpH7lEHkEgfegUtV05ourU"),
    ("IPZZ-435", "1SdmXc5l73yT1E0PCHJEfYVz2ehghLT1G"),
    ("MIDA-039", "1lxnfKOdMZIHw3FFgzQPB6eK0l4qDDP2G"),
    ("IPZZ-484", "1zkuQ1CajdIdx2nmfF1PKHm7ubccqgkyq"),
    ("IPZZ-081", "1hHITPxmwcpI4f06QdZU5OZvWibCBE3No"),
    ("IPX-466", "1dEooMTD5P8LfhDl-kJ-0liFoFGJ9xZed"),
    ("IPX-612", "1KwVy43jIz59Ev6Y_EyPl9SuP1kRL9fFL"),
    ("IPZZ-677", "1g9dCQX5QS5su-1Z3Rf6V71UPJ78HSWaM"),
    ("SONE-405", "1X8y10023x4GB7DvCL6WgB9CKJ8Wm7gmv"),
    ("SONE-454", "1B4T7sppryTDraZthaoJh0NNoynFg0Ibu"),
    ("SSIS-194", "1AuG-2iqn9xeaT2kqKSmVI7W1iry9GIin"),
    ("SONE-565", "1JZzZh4c-Y0_7EbPOPYBC3tr3UgBIBdBE"),
    ("SONE-853", "1fjeGcQw-cxmIBL9abQO1sJn2kZXlQvID"),
    ("SONE-499", "1Ugyrvfj6_wNUGg3tW8FkHPg9udhWTm6e"),
    ("SNOS-320", "100ZdrQKTOn-VXETwMfnJstSK7geSxnee"),
    ("SSIS-334", "1vctmDRHhnHUAxNH2KIMRMbov3CFY3Q21"),
    ("SONE-543", "1k4U6ickWck5xGTJlFQRFozSZyFmJNS7Y"),
    ("SSIS-984", "1UQodCv4YSWux6kc7WRMVSyHiHkVRFw0k"),
    ("SSIS-387", "1rpAku5mnsBORBBezIo57qZljzIx76XFa"),
    ("SSIS-531", "1-ZYSXp39LHRHO3xbYs9sZwfgsAerWavy"),
    ("SONE-642", "1zBeECW-4OCE7zhgpokcLL_-aJREjVabc"),
    ("SSIS-440", "1cuP7Cd6MmrER9K3jY-lKT8xQxO8ovlH4"),
    ("SSIS-499", "121qJz6zHkrv5ptpmkNH3iPAvL8XPV9oX"),
    ("SONE-687", "1qwr6i_8t3hysOf3aqdgZg5bMOAdlK6J3"),
    ("SSIS-762", "1S18--sO6g5IqMqkYp88xrugGQoyJGazQ"),
    ("SSIS-607", "1PdYJw5KoQgdlz4-VPGcubmOUnDE6vTwy"),
    ("SNOS-003", "1f_GhiPPNjN-Ejjeari6pBsqbXDAp5fdl"),
    ("SONE-200", "1pqPyMoflHx5joVjb6cT0_1bckpcVi_Gn"),
    ("SONE-763", "15RATpTPhZsuBrkg8NQyjsaxHGhbOk_46"),
    ("SONE-561", "1xXJz5x5YFSGsXgnRFs95XQzHGwBGeKhY"),
    ("SNOS-056", "12um5m7oBUdOSV_EO9hDpvvSBTybsr1tX"),
    ("SNOS-168", "1tvsByVzdyHXBY0xolVhTqXrbdAs7P-Bm"),
    ("SSIS-361", "19TRWBv3tPaE_7AmNSYIx0eL_NX1fxH3c"),
    ("SONE-817", "1nGGcgUQZs-DBcz0c0G-6tGeubcbZZRbP"),
    ("SONE-266", "12YAx_PlyH8-KLvGgaX8c0kp_qkvthuPO"),
    ("SNOS-275", "1g5AZoQcnCkWlqVm5vbLzXMZ2NLKIsUCM"),
    ("SSIS-595", "1nMXoDdL8gzPUQU5wqEAzT_r5bL7VgnEr"),
    ("SONE-153", "1w-hcE3F61Y8xp2CjoEscIWGtxZkYM8PD"),
    ("SSIS-839", "15KS36d7XRdrWNstbm_AtwC2WijyNBk-7"),
    ("SONE-725", "1OpVJlw_2Y8eM6pb1GkXEuKyTCwhgCPz2"),
    ("SSIS-308", "1cGKA2CJJERejPo9tkSQXTCGx47EhdN1T"),
    ("SONE-360", "1YWpiX-I3wNEMT9XY8-7JVmdoPeZWRL7m"),
    ("SSIS-951", "1GWwUoTyfHbnBk_0p1p9jcbyVgs_KqDo9"),
    ("SSNI-589", "1b30rfsRN2yTf6J39VE54dgngk0_xXevh"),
    ("SSNI-030", "12qUqEFPUQkOVeuvPi13oQyGK6hx4Xh1q"),
    ("IPZZ-077", "1dl19iSfe7d0fu6_zKg39tZWDU0x4ZXuh"),
    ("SNIS-800", "1Creadn5sr3xCq0qJQKGUSAkYHdYwF_yT"),
    ("SSNI-378", "1UUgsfMQ_9dkqVYyxA9_WtXnE3CK1vZhV"),
    ("TEK-081", "1pvOXqkfSNPUu7NieBRZj6-8bibWaUUwZ"),
    ("SNIS-896", "14XFbFvhV6uxOWv6NpZOOlXb1V99OW70u"),
    ("TEK-083", "1BOXKS20Z5-S8TiTmisVKptG90Eu4_jAe"),
    ("SSNI-703", "1RI4H3SlWs_hbS-xmnUi9mpnIo9IjKNIG"),
    ("TEK-080", "1YlOJn_d5uiODoIoIJEPhUjdJhLxyiWle"),
    ("SSNI-826", "193VCukd6RJ_z2OpFA3M2SXwCCbUjWrjk"),
    ("SSNI-542", "16CNllbD6Nhyj_zhzssOEZ0zyJalYnwjH"),
    ("SSNI-344", "1OhqrYU4699ABN5I7-rI92t2gdTzjezm9"),
    ("SSIS-778", "1Jros05QlCSeDivZy1Qw0Dg3CGRxMzD-H"),
    ("SSNI-077", "1CmoxFgL_nY6iJRiQ4j-7RBIFxWZooK2s"),
    ("SSIS-570", "1MLH1oRsW29uOLOC1yWgRGA1TIeZN5pco"),
    ("SSIS-541", "1mvszwcKqxTvpU0kLYv2F1_d5ep-mWBE1"),
    ("SSIS-241", "107NBcHcsgsBXmjy-8Y9__ne5lowY72dC"),
    ("SSIS-509", "1UnSSsrs2YTWu4YVlH42xTuBCMYOTvhof"),
    ("SSIS-313", "1QvUiOwtNeNYCqI_-DOO6Jx5dQMBSFQLZ"),
    ("SSIS-477", "1kkJnEyPrN0mvD9kXgLnKWBaroJMusvbr"),
    ("SSIS-338", "1MKwR36d_KsPIfYM60GFzv4sJmt9KxfpS"),
    ("SSIS-448", "1ObJyklop40PPk96oAYQn-CtwvpQ0gPeC"),
    ("SSIS-181", "1EUvmo4J5-1XKdz1k4omwNIBPtgJnkaKf"),
    ("SSIS-211", "1WX4IfEIbqtEA6jF2b6qwGODG_sqX2-_x"),
    ("SSIS-037", "1EYp99J7J_ge1pq75Sd9Fp-s_NUNUyXsH"),
    ("SSIS-088", "1emr9irrhu-8rO6lvBqigYxD6nqcCkMxc"),
    ("SSIS-737", "1FRg6nvnF9qNnF2czXjZgqhOfXooBVYXS"),
    ("TEK-097", "1j4KeMZ0bCzOVzB6VOWGsP5nuxvsV0h-C"),
    ("TEK-073", "1Os7YY9atraBAvlYqZnGo2WsoHS7BgiFz"),
    ("SSNI-939", "1OHD2aK2XLVaE8d7uqrTZHEODa7Rh7BjS"),
    ("SSNI-845", "1NdnQgBfPtidNArhVTY3gMrGWd-l3NSP0"),
    ("HMN-915", "1e3UnpGGkDVF4xHdbn_DmuhfhHu8AmDCL"),
    ("PPPE-449", "1CSoKffXaCyptFYdFUIt_chkUJhGzJ_S0"),
    ("PPPE-435", "18O10i4Gja7pMSAWbyRWy_7JuXpqgWN1d"),
    ("START-298", "1nMajlGR2RfSZ6W8O8EVH8FGIH-5utpdd"),
    ("CJOD-527", "1pqS2tlZXHF2I4tg4wL-YxYsEbTNN3hD7"),
    ("NIMA-086", "1VdjZKMOrKCCJJ0a2vNuXevdGWilx_-H9"),
    ("MNGS-051", "1deNbqyrWRSa6PKx5dsEm8OBbDKqYHmTX"),
    ("DASS-945", "1xjQx17FyBPUpPbbYhOpv58L7jtosNAGT"),
    ("ADN-801", "1x8laaTSGZt8_6a8w_THIiH5fh7jnm9eq"),
    ("DSOD-133", "1Dwie-GbkTXP8UqnMmJlsq5Ir5KJmWx6C"),
    ("JUFE-622", "1z3-cTCQv9H3hYmR9m1Bg-CmelqefFzuZ"),
    ("JUFE-617", "1c7hTOC4MikKERJvwl7a6awSIU_guoRyv"),
    ("MVSD-696", "1umsKmXmdZnHMTdAv1o-RWouxeBuXC_Zs"),
    ("HMN-904", "1QUFIj_Ei_PBgk97ohVqGS8tTyesej1t5"),
    ("MNGS-072", "1veRkKSfCFEMFQG0lELCTtVDaLBbMCV9h"),
    ("MNGS-070", "1TJoZjXqt0GiU4z1S3IcwaZnWMYfezOx-"),
    ("PRED-886", "1rQ1d4BeXPd73DLZ2ynDGwt1cJNsYWzqV"),
    ("NPJS-268", "1gZeppwvZ8j07F5fqop_ZJRP-vkLJqQ_L"),
    ("CAWB-040", "1DxiBm3UUHtfbk-4I5z5wSKDAtwG89sN8"),
    ("NSODN-025", "1KdZYiyxT6Mm1S16hr212rITCz3BO4jDq"),
    ("CJOD-535", "1PyHEPsDze-0DDKX4z5bUjAOAu3mPirqz"),
    ("DSOD-062", "1aHN_uQdRR2wsqKXs24QcBLZ-eOp0LAFk"),
    ("YUJ-066", "1Gbol6e_PgQRO9nKAzLH1lZRya-7ARJDz"),
    ("MIMK-279", "1jx_dqRQdf6d14AdFLmPmOdtT8zSYJhzR"),
    ("CJOD-522", "17HG5sYTGtie5x5c5r5nCI4GrE6zl2fMU"),
    ("ABF-029", "16B2qzdpulxw6keV4upcTXr09ZY03SKVX"),
    ("ABF-087", "1wJKW7rM4cwWkgcAU5b3GIuoknvkg6U8h"),
    ("ABF-007", "1fG-eGkhU6CoYsIn57s_49cMeOd-OabCj"),
    ("ABF-137", "1EfoQY-_9CvCq_SnAGh3pfmMFkyxp4wcL"),
    ("ABF-063", "1K5MNo907rACsoWwmYhADIHg0peeK4aOL"),
    ("ABW-121", "1hQDYasHCvmebt5v6lwBDISrxPTm7-QNR"),
    ("ABW-006", "1H89odR00zmr1r_HNg4rBqUcpCOQkRtcA"),
    ("ABW-135", "1-GNB0GpxJnbWEp7JPqLIcLvOVqpppmSp"),
    ("ABW-023", "1wDy0sS8dBlFz8ObXW68LmZmxzRbtOTCf"),
    ("ABF-319", "1XMFW3VlNKfw0-sKGDzPxqxYumnhrnWeR"),
    ("ABF-255", "10RozyTz4TAsaNjHCDKatujqwM1qPHMX_"),
    ("ABF-399", "1j6MvbBoxe0WbxxEEBzAFUgKbrEG8Uh3l"),
    ("ABP-995", "1oS6evLGhtoRUYVuPO_w9CevDEFT_B-wj"),
    ("ABF-376", "1rpYW20IKzjx-x8w2FzGFZD4FFs_pJ3Na"),
    ("ABP-870", "1xR1G7QOiLSPvNy5oRs62mq_2WLghgSNm"),
    ("ABF-391", "1FOC8INwC1wKa834En_PWQaLm22pNLRSK"),
    ("ABW-305", "1PR3q35gFR9w8Yv_QK0fjj1bNMXSBNavz"),
    ("JUQ-540", "1ffguoi3g2V1VRSCDEJEUBJXbUx2N1a_x"),
    ("JUQ-695", "194Bv-toz_cWOMKGH6Z7B1pub030UZID1"),
    ("URE-106", "1xh_hFeNfCh-QZqR3rqLk8GNFnM2S39lj"),
    ("JUR-147", "1-0myGECQG7ahxBMVToeXIO9mdyqmN3gJ"),
    ("MDON-040", "1bVI_ZT8iWRqLqDTmjYz151JU-DKZUmwA"),
    ("JUQ-321", "1Mi81E4Ss1TCeYTgvNETPv8xSb0-me1v1"),
    ("JUQ-340", "16j_XArj70lEefpAeK5zNf7_ahgOCoiV1"),
    ("JUQ-439", "1EIAQ_89rnmlChLoTunalf9ndVih_rSXh"),
    ("MDON-065", "1kzdpZQZw4d3FQ5NotpAqLjYJhtDSHLMS"),
    ("CEMD-783", "1Lp8hECXeLbgeHjktUva4zleYHsVavwnM"),
    ("CEMD-775", "1bjskONfP5_yPQpMR-hHH53vXS2TblZF1"),
    ("AVSA-450", "1qGVoUMH_9xKWpv_OB3iKjHyDGOLI0VVo"),
    ("JUQ-511", "1MIRN44ryv3opTvJkBWg5HoZ-zQU9yE6-"),
    ("SONE-615", "19-abJTjHmFgQk4hRqHJV38JE_0D1s9Da"),
    ("SONE-682", "1sNuePpqu3G1CuOXJAr72JGmQLcWV0XOG"),
    ("SONE-846", "1nHmmhlKdXrQtPwwfHH9HrDR6tQeoOQeB"),
    ("SONE-974", "1G4W-W3OITni0BIcv093qxZ7d6tHZ7CE-"),
    ("SONE-912", "1A2a_aG_6MaT6Cd88WBwfpQDe9LfHrQhn"),
    ("SONE-991", "1inz366rvoA6cBiFeNZdBSc0e8CKdg733"),
    ("SONE-638", "1V9eERFZtW-9v7mw2g7dRvTQGDhjccG40"),
    ("SONE-614", "1RCCj-Zoq6QSMig_66Zxg8IWt124eFFoY"),
    ("MIDA-345", "10eecr_x59JoFUzL1ZOrwV5X3DKlId2TQ"),
    ("MIDA-138", "1lVRO86mpl1E_2RkxTufI-Jmbm_JYGJCJ"),
    ("MIDA-176", "1Xh4K7sRIgp2l1fgwu-df8Heh1SoeFLF3"),
    ("MIDA-101", "10wru5yAC3v378ryCCp1QUv7DCL68eZEn"),
    ("MIDA-213", "1d_fbjdXlw0LfoxJP0Nh-SH-RdEtDt4ak"),
    ("MIDV-024", "11GTJBLyc4_1UcLPoVWHZ7mQQiJYzamyl"),
    ("GVH-643", "1wdxauqdkeDVs8cCEHttXumqEYvrKEk6G"),
    ("SNOS-038", "17tDiXlxy6K2nqzqUTN3qyQHQJorNHGo5"),
    ("SNOS-093", "15yY7mJAhrleqOkRMh8AB3DD2rgtoX5wp"),
    ("SNOS-131", "10MXzXJ27-RVg5ru6EDyHbRML88JbFiCa"),
    ("SNOS-183", "1cGlyOP9uN55KgEgApsg27G1jrkkChRi8"),
    ("SNOS-209", "1L_rbLVAM0nqeEBI6ZoFtYxKwaOzRD_h7"),
    ("SNOS-258", "19r8Ld9e3nxeP7XzXZvQpe7tuesLtKo3z"),
    ("SNOS-313", "1JXmAUsJhPHGB7QMa7bE2ZDDIlKskKEjc"),
    ("SNOS-384", "18D1DCrOkLh5-V7ifnHC02SPmEno5Bjkp"),
    ("SNOS-461", "1NBRCjkjZaRlk-rUqQPJOXIdI2iSu0JxO"),
    ("SONE-758", "1Ue6NvOt5prXrBgAmo9Ys0yzOx0EpKxSC"),
    ("MIDA-798", "1UzVIXfpKQ99JKTqJf9dY-780iPY6ilrG"),
    ("MIDE-974", "1PTWr9RDt4_o7DryeNcMGn0muqooOsRsl"),
    ("MIDV-011", "1C-vUcOYwKK4EQ_uvIsOb4We_2UtXS84P"),
    ("MIDV-285", "1gR3PhtRZ7hLpE6BBkxq0Gv6bUuhEStlR"),
    ("MIDV-433", "1QwqbvunT41jk-8sls3HjiPfNnDBC_Up0"),
    ("MIDV-770", "1gDWn4o2tXBxAuCUMMQf9HV2MrlZnUlb5"),
    ("MIDV-805", "1SlrPMDYgnCzb4UxJ7Ocn09r8J4kDtQ1J"),
    ("MIDV-872", "1HNKfUUooEPHqzhz87AVAPk5zDnXNhW70"),
    ("MIDV-908", "17lHB5aAwVRPw6qc11mB1-3Ux9zXEXiCF"),
    ("ABF-105", "1PvEjaBRG60GvId0JU8SySJ56QzDl0zDN"),
    ("ABF-125", "1Vl48hv5AgGNtvwliGBUmawOk_SwX_r3x"),
    ("ABF-246", "12QMXQZQ3d5hvWCjOyenuH0yLtbsr90MQ"),
    ("ABF-295", "1xLJF-eKHkqYADOidF_XWr02Ea_wW7ZAC"),
    ("ABF-306", "1ZuJYkTkvPHJiZztSyHCea5H5wyAPmdLp"),
    ("ABF-358", "1VzhK-z2iR8Dn-aXrD6AUOp7LofPYcEs_"),
    ("ABP-933", "1Vl68dVEndqWTy6R11RFzZq0q-fB3bC9w"),
    ("ABP-950", "1UboZtOIXh5plzPQDljKneF78fJj8mOFT"),
    ("ABP-960", "1WRgNpHu0ZatRLxm25am1X00z6OjO8ayV"),
    ("ABW-015", "1oAKLMQQgWxY7ncCv9SqGCc0RsrbKPQlY"),
    ("ABW-043", "1gUsQ9TZJNIYcARopIzYWpp00-5v7ViVB"),
    ("ABW-087", "1iwkCSCyuSnDm0jPqPaPRjpLmZJY7hrdt"),
    ("ABW-153", "1kFnpcpbT2t1LIz3i3ZFEXTBlAsLJsNJT"),
    ("ABW-265", "1Yi3xoHi1o5xdsdlWJ5Bjpp4Q8MdPbbLQ"),
    ("ABW-296", "1afMMji9OB-AK2i_x_gsITXk0eGBGgjGc"),
    ("ATID-318", "1UI2M_s9iZE1m_yV3yu98Y0mDRZdlHopQ"),
    ("FNS-122", "18_LOk4R1eMRmc_4GK7Q2DHSKnE6X2ggI"),
    ("FNS-193", "1DuMXEbLsxQf00OE93OPTjC766Gp51t2b"),
    ("IPX-983", "1OaZ--havJMXWQdRgxpbAZLKyAYk9GIiU"),
    ("IPZZ-009", "1miPTdXSSRlOz6RB71w1N140asMQjlPjJ"),
    ("IPZZ-023", "1qUG8bFQX7kPNvfGMy9go6yHBMk0nvVZJ"),
    ("IPZZ-065", "1ghQAA6X-_1L_cOr0J4qoPFwWiF9PzMfq"),
    ("IPZZ-090", "1wiO5nF4XzSux0JwChI1c1nXlLjFyxG3v"),
    ("IPZZ-479", "1huj-ugWIAGqpQPHqlw-fhLmNEGo5pef8"),
    ("IPZZ-547", "1b2MWeeTBcMNIqyrwoXQcCAY-ouloy0iW"),
    ("ABF-030", "1izn4zxgFMuc_XY2P9lp2-PZ_VXzqu8E0"),
    ("ABF-057", "14wD66RZS6E530iV4CTGQ0MhUcVKPKDxa"),
    ("ABF-068", "1vVSDr59BRD74CJ8y5W3quamsL7n8UbS-"),
    ("ABF-099", "17-jjoHNXR23ZLdCkaDvzEtIyviUaLmff"),
    ("ABF-109", "11ZTtndy-FIOJds--k06UzlSZ1aEQqF86"),
    ("ABF-120", "1r_QEdzmPp6Qr5cZFvyfKKAGvDDFeF87q"),
    ("ABF-131", "1NJD3UQPMm2E3PXnKV12_S2yi9Ze9oLAX"),
    ("ABF-153", "1zQl-ThQ-3I4AcK0qyX42JqQmqZlB9alP"),
    ("ABF-193", "1qKJQQg6K3hP6alZyXoRlJBQlOrEelY5K"),
    ("ABF-203", "1mWYciqlpmbXYViCvk4OZgyZQO0T7JTuE"),
    ("ABF-213", "1ZffzLWM8gGs-H_RzCYyGLSAV9LSxrIA8"),
    ("ABF-290", "1PzNdBaQ3lixxnUrf_M3YAXaYUrYiDTxj"),
    ("ABF-301", "1EFmJzbZ45IQvA20NVyWvgnGMyWOEZ5y6"),
    ("ABF-312", "1B1ApQfOhkQxf8yf2lCKHDpXtu9zTVDEH"),
    ("ABF-353", "1JTc5k7A5uofux9gmNrrG5SLtcNDfzgbj"),
    ("ABF-362", "1u8gXutBs4HZnbXaxFxU3qYiTQOiFC_Y7"),
    ("ABF-380", "1xVlkzrCCibNpi1jtfNYp8KmH8_kAWu8Y"),
    ("ABF-387", "11Gfd1_IPKA9nNGWw-t8mX0m5vBbp1ySD"),
    ("ABW-097", "1bKCCw_r8OTgusFBJhtFnPKcJXTikSHCK"),
    ("ABW-147", "1bFlgQ94h1HzYZUjzuDm7UXryyyFjQC-N"),
    ("ABW-194", "1an6VGnJ-ZwDb0N48_hElURyei1VM68-a"),
    ("ABW-204", "1K7lCh48olM7L5Eztn7KKZWeuUv_hZ0w6"),
    ("ABW-216", "1B6poBei_9_Pc6_CXpP_YStTG9nf2LKsB"),
    ("ABW-283", "1jX34Ug8qSwN8sydXyByvhx87dBlKnPau"),
    ("ABW-293", "1D6ib7htpASLBYu3WIMImhrhjWAo05WVr"),
    ("ABW-302", "1x_Ru4z6fYOgQjzyafZhyCeBk8548NzHN"),
    ("ABW-311", "1m1DjY1XKWEsFLHJqDpWJg7zyKSiNMaJk"),
    ("ABW-321", "1gaxkWeEvSiBNcbROMIjdyMQiewosIPDg"),
    ("ABW-330", "1sQIPySfliGA309u4w_vpqK2v1nQqL5JY"),
    ("ABW-340", "14Ztv1z2tqBRYBRhO6OsqcdM1d7f84h3k"),
    ("MIDV-459", "1uxxI5jq2gKieuU22lIaBBL93_rnBoF_n"),
    ("MIDV-488", "1xycu010WukFG-EZnuQqiVZNOZxgCsncL"),
    ("MIDV-670", "19ft1cmWkMdMHSm40WcJbIwCN8heuNxJT"),
    ("FNS-270", "1oOyXdohFe3kaCBjJciJWogwcUPauPcTi"),
    ("IPX-602", "1EDL3u5M4X2Q0QoJTNBrnIQEvsPRu6ocP"),
    ("IPX-782", "1X9mwM2HiUucsKZNH6PV1qKlyTxK7LrZp"),
    ("IPX-799", "1QVLTbfo4ARXiMDoe_qL3l3bLQSmgYKM8"),
    ("IPX-817", "1FHHc9gr640FvHmnyD0IzcupUhendJogq"),
    ("IPX-904", "1cftlDBIIRiIvFjISUDMheqIA05fm5FLY"),
    ("MIDA-024", "1dvNmIIiwDBo14eFk6DVmOyG2hKRFUwes"),
    ("MIDA-387", "18i9CNH4XSbG_uZoFFAoaVQaXiOekd7j1"),
    ("MIDA-459", "1Q28JNV9eB9p3l51b_5Bfz7boJZ-Caoj1"),
    ("MIDA-574", "1FAcV1-YI3_3i9ce6C8mHdWMIGzmWLpcR"),
    ("MIDA-649", "1NDfHyeQfybPQGvFyPn4smIpiTHUkNYee"),
    ("MIDA-726", "1TO8rlAE-l4ovv3Nhmd5TTHsetiXYdM9_"),
    ("MIDA-762", "1THoz624QbCel8gLjmkH3SJOMaRsCf_q9"),
    ("MIDA-837", "1a-7ecD-TZfP7-Uo_QKlkglE1tIY5x1Cm"),
    ("MIDV-041", "1DCjfKs3coaIjA2ulr8kGLoaJd2P1maqG"),
    ("MIDV-077", "1P2qNT8HgNth8qKn76yEQeTMJGZeh4kpx"),
    ("MIDV-229", "118hjS4yMe-7QRMInoDWSyGeQacrJJemI"),
    ("MIDV-248", "121tcVjGDfBm7VZmoeJ7xi1Xk37UDrFLm"),
    ("MIDV-267", "1Ax_m1OPlNkn8w2S8eUHyobN7ip4TEj9v"),
    ("MIDV-995", "1Is7rRNaHBjlVopQx8ps2jhKzqD7NN-Lz"),
    ("MIMK-267", "1rEHfID-l3AMj5SSEYaTAQvnS5bgl11oc"),
    ("IPZZ-269", "1DC2PrqaakOPtiyx7y2mrZDoG4B-Kg68b"),
    ("IPZZ-367", "1sFlTixjRfeeIMSw-SxMwh-uFbGjyN2ta"),
    ("IPZZ-451", "1BlbH_bv2uT4R6ErtqAgogNfnT0I8GVBN"),
    ("IPZZ-599", "1rwP19780iUEu9htj9QZGg7n-Ktv8B-FD"),
    ("IPZZ-629", "1e6qSp9v5USaorDwhkCPiqBKYMi_iKUzf"),
    ("JUQ-775", "16oPbwm_YHbDhvg6biEilBJlmwFgLUWJT"),
    ("JUR-020", "1KuGG8jTf6Zlg9ouQZgpDSKHIxT8qWuEM"),
    ("JUR-153", "1nJPO2OnzCYz1GbgnhYze41s-VQE0gU_b"),
    ("ABS-139", "1Eco_djoXowPYKhJErmLRzZtq6KRgVR46"),
    ("EDD-202", "1N8vElKGvSdHO_W2bmeg2hXr1KI6sN6Mu"),
    ("DASS-965", "1yNKr85Q1uS9nnOQAb9RRSY_mOE1ol-FS"),
    ("IPX-002", "1XOnwkNaoHIec5WZMIUkIxHQb6h4K8AXg"),
    ("IPX-018", "1WQ4wwWBfhcHPSNNzeiN3MzogUtcQvQME"),
    ("IPX-219", "1axx9qVDU9u-MI6neTgnkiALXD8czkXku"),
    ("IPX-697", "192KQnnk-xCMW9ZBYjmPBfCOIqCvVFkwK"),
    ("IPX-714", "1uvWcfcu0yvXJYqaKoUQ5qFhQy4Khm8Vl"),
    ("IPX-732", "1bfkFzkVE3T8v4Ga4NU9o1DAVFDbCjk1Y"),
    ("IPX-766", "1P-rRrPpW9qDiioSuznu4elYxfqtx_ce6"),
    ("IPX-801", "15ZBS1XgimKvuI2AkSCkTAv5MeoEbyU-F"),
    ("IPX-819", "18LHUC2-4mXQoC08Ake4zJACK6M9LMXEg"),
    ("IPX-838", "1zvgBD-NfEILPnePmVHOiZ1WBChjVjkj9"),
    ("IPX-857", "1zpBFRn6VrcK61C85lQlQ0Bz6MFhsuwlw"),
    ("IPX-889", "1X0ui5gauaEpKtFLhfuEjDPNQVYPwkpkJ"),
    ("IPX-906", "1EmGPqg-VDVB3U31CLq37VFz5WYY_6v1g"),
    ("IPX-922", "1XFMqnp9m-ntQNE3Bai70QNtylN1Cqa9m"),
    ("IPX-973", "135vbqvRznPgfvmTelSqxeTnHuoA4wHt3"),
    ("IPX-998", "1ARKQtZxnZ7fefNDmUFi06M3l3kbImGvk"),
    ("IPZ-828", "153V4lFnwhRFiX3ahJ7fZIf4_miGlmF_6"),
    ("IPZ-844", "1Dl79UTrUVvBy1UbI0_EWvCATwL5VCmWi"),
    ("IPZ-875", "1ipUaChoaYkmyVTtmasJOm42eAIDbk93D"),
    ("IPZ-910", "19fFoXBEfDpp3lzyI1BFgQWsCbTHkrzG2"),
    ("IPZ-931", "1kbR14AkGUB74DlfeBcTk_BSn3gjZTGMZ"),
    ("IPZ-947", "1YoPzcfaSScQC25MYuqxUO3aRCnCir7Q7"),
    ("IPZ-964", "1S9XMBIweuFxR00UddIDxMx8d-iHBClhj"),
    ("IPZZ-024", "15Sh37syi3MHivtr968qAFH5KonCTIVEI"),
    ("IPZZ-039", "14zoGRDy3WVCJTjdQLtfCHFVJsMJ1UsHv"),
    ("IPZZ-054", "1pwl4ljvc6T8VqXICOmminSzJD8XUP5x0"),
    ("IPZZ-079", "1oTTs-Wt3V8bW5kUI_45hBiCOVzZrOM8e"),
    ("PFES-012", "1nyHfebA2X95tK4lFDNNOG_Z0jG_Y31A9"),
    ("ABW-032", "1Ag_psxuel2w1jqTJfBwO67k29fA0cdXx"),
    ("ABW-054", "18wp6UWZFO5JnFMnIgrjYVQDBP7bCbe8O"),
    ("ABW-096", "1qXbdRxbBZnK82hebVLngwqmqSPKV-wjQ"),
    ("ABW-108", "1DhtxLmX4IYt7QopuZdPyKuz2nC8p000j"),
    ("ABW-187", "13MkwTNJ4o_2LkkpVbdRNATUcKp9mqplx"),
    ("ABW-232", "1aEClCxhJABF25kI0Gv4iQSJKAdZzH4yp"),
    ("ABW-244", "1JSJq5a78Te-TUdTeRBTX0Qc6m8hU1AtF"),
    ("ABW-286", "1xb8cqMZSW4E1aQbPwNUsRyYYbMf6TsPw"),
    ("ABW-324", "1DCzXPWQakbI6W7fuMvfp3BZjH9YY1qsW"),
    ("ABW-339", "1qPcvSGdMJnLLbamrZ05sHa6klp-21csY"),
    ("200GANA-3166", "1SNSIzoyzwEpyQQHP9TZ8S0gISWBg7Ywl"),
    ("BF-741", "16mgr2SdMcK9e_A3gbx2tW8izYei4Zolb"),
    ("GANA-3166", "1FpavYmTwz1K3CbCBFj5QJzqsV8EWHcJv"),
    ("JUQ-372", "11qIZupzM8on_va6Ds5F_urr48p02shLX"),
    ("JUQ-404", "1JLUXuY6qJtJfHliX0LaVeii3D9lh5keM"),
    ("JUQ-563", "1_COXvFMO1nNKvhjueQxPjEMN1nVdJ7Qe"),
    ("JUR-325", "1MrROe4FyTV37eysVIPSVHHD4_3svg_qc"),
    ("KTB-124", "1lEEnM5CYfuOBeMVS74zKp8vBeCcGws38"),
    ("LULU-176", "1qzAo9PPHWaR6aV6uUK0dr9ZKAPfNh-Gh"),
    ("MIAB-053", "1XHW4KeteP1L7hHzDk6ea2DhHS0VEr_xD"),
    ("MIAB-082", "1tSBHgs8PShBF5Y0uGzDHC6uEzYBHkVPY"),
    ("MVG-120", "1TOkc0mCrAFfT64HBpQWJdKW0TqoD0Kc8"),
    ("MVSD-593", "1G36cYnEqp5-Rn-E88KmJZQu8jktHtBpw"),
    ("MIDV-615", "1GodDMhBGIzj0YHoGvcBde6_GtxzSftsj"),
    ("VICD-391", "1R69PEuSTJ3Mr_IOo-KpRv_O_7d8ojDjp"),
    ("INU-047", "12ECpX5LN1j8mMQZqFzCcjEnuIfV35kB6"),
]

GROQ_URL = "https://api.groq.com/openai/v1/audio/transcriptions"
MODELS = ["whisper-large-v3", "whisper-large-v3-turbo"]
CHUNK_SEC = 600
OVERLAP_SEC = 3
OUT_DIR = Path("subtitles/ja-groq")
COOLDOWN_FALLBACK_SEC = float(os.environ.get("COOLDOWN_FALLBACK_SEC", "8"))
MAX_GROQ_WAIT_SEC = float(os.environ.get("MAX_GROQ_WAIT_SEC", "180"))

# Per-series audio normalization, confidence filtering, and local VAD profiles
DRAMA_SOFT_PREFIXES = {
    "JUQ", "JUY", "JUL", "JUR", "JUX", "JUFD", "JUFE", "ADN", "SHKD", "RBD", "ATID",
    "NSPS", "MDON", "ROE", "ACHJ", "VENU", "URE", "PRED", "IPX", "IPZ", "IPZZ",
    "MEYD", "MDYD", "MIAA", "MIAB", "MIAD", "MIDD", "MIDE", "MIDV", "MIDA", "MIMK", "MIRD",
    "SONE", "SSIS", "SSNI", "SNIS", "SNOS", "STARS", "START", "STAR", "DLDSS", "FSDSS",
    "ABW", "ABP", "ABF", "ABS", "CAWD", "CAWB", "EBOD", "EBWH", "DASD", "DASS",
    "PPPD", "PPPE", "WAAA", "DPMI", "SOE", "ONED", "MNGS", "DSOD", "CJOD", "VAGU",
    "KAWD", "PGD", "RKI", "WANZ", "BBI", "HND", "MIKR", "XVSR", "LULU", "NGOD",
    "FNS", "PFES", "MVSD",
}
TALK_AMATEUR_PREFIXES = {
    "390JAC", "200GANA", "GANA", "259LUXU", "SIRO", "MIUM", "FC2", "GVG", "GVH", "DANDY",
    "NHDTC", "SVFLA", "CLUB", "HMN", "DVMM", "PRWF", "AARM", "AVSA", "HAWA",
    "1PON", "CARIB", "CARIBPR", "PACO", "10MU", "HEYZO", "SDDE", "MRSS", "JYMA",
}
LOW_DIALOGUE_PREFIXES = {
    "ANKK", "MISM", "DNJR", "DDFF", "TYSF", "HUBLK", "MDHR", "DMDG", "HMGL",
    "BONU", "BRK", "FP", "KV", "INU", "VDD", "REAL", "DDT", "SORA", "PKPR",
    "CND", "DCOL", "DGL", "GNI", "BDD", "BF", "FCT", "MNSE", "MVG", "VICD",
}

AUDIO_AF_STANDARD = "highpass=f=80,dynaudnorm=f=150:g=15:p=0.9:m=12:s=8"

PROFILES = {
    "drama_soft": {
        "af": AUDIO_AF_STANDARD,
        "vad_threshold": 0.25,
        "rescue_vad_threshold": 0.12,
        "min_silence_ms": 600,
        "speech_pad_ms": 250,
        "no_speech_max": 0.65,
        "log_prob_min": -1.00,
        "compression_max": 2.4,
        "min_cues_per_min": 1.1,
        "min_cues_floor": 40,
    },
    "talk_amateur": {
        "af": AUDIO_AF_STANDARD,
        "vad_threshold": 0.25,
        "rescue_vad_threshold": 0.12,
        "min_silence_ms": 600,
        "speech_pad_ms": 250,
        "no_speech_max": 0.65,
        "log_prob_min": -1.00,
        "compression_max": 2.4,
        "min_cues_per_min": 1.0,
        "min_cues_floor": 40,
    },
    "low_dialogue": {
        "af": AUDIO_AF_STANDARD,
        "vad_threshold": 0.25,
        "rescue_vad_threshold": 0.12,
        "min_silence_ms": 600,
        "speech_pad_ms": 250,
        "no_speech_max": 0.65,
        "log_prob_min": -1.00,
        "compression_max": 2.4,
        "min_cues_per_min": 0.7,
        "min_cues_floor": 30,
    },
    "default": {
        "af": AUDIO_AF_STANDARD,
        "vad_threshold": 0.25,
        "rescue_vad_threshold": 0.12,
        "min_silence_ms": 600,
        "speech_pad_ms": 250,
        "no_speech_max": 0.65,
        "log_prob_min": -1.00,
        "compression_max": 2.4,
        "min_cues_per_min": 1.0,
        "min_cues_floor": 40,
    },
}
BOOST_FALLBACK_AF = "highpass=f=100,lowpass=f=7500,afftdn,dynaudnorm=f=150:g=15:p=0.90:m=10:s=8"

HARD_HALLUCINATION_SUBS = [
    r"ご視聴ありがとうございました[。!！?？]*",
    r"ご視聴ありがとうございます[。!！?？]*",
    r"ご視聴いただきありがとうございました[。!！?？]*",
    r"最後までご覧いただきありがとうございました[。!！?？]*",
    r"ご覧いただきありがとうございました[。!！?？]*",
    r"チャンネル登録(?:を)?よろしくお願(?:い)?します[。!！?？]*",
    r"高評価(?:を)?よろしくお願(?:い)?します[。!！?？]*",
    r"次の動画でお会いしましょう[。!！?？]*",
    r"また見てね[~〜!！。]*",
    r"作詞・作曲(?:・編曲)?[^\n]{0,25}",
    r"JR東日本[^\n]{0,25}",
    r"東京都交通局[^\n]{0,25}",
    r"地震発生時[^\n]{0,30}",
    r"あなたはあなた(?:を愛しています|のために)[。!！?？]*",
    r"あなたのおめでとうございます[。!！?？]*",
    r"字幕(?:作成|制作)[^\n]{0,20}",
    r"MBC 뉴스[^\n]{0,20}",
    r"시청해 주셔서 감사합니다[。!！?？]*",
]
HARD_SUB_RE = re.compile("|".join(HARD_HALLUCINATION_SUBS))
SOFT_HALLUCINATION_EXACT_RE = re.compile(
    r"^(?:おやすみなさい|おやすみ|音楽|BGM|早送り|おわり|エンディング|母親の声|お疲れ様でした|"
    r"お待ちしております|おめでとうございます|私はあなたを愛しています|"
    r"お腹がいっぱいになったので|お腹が空いたら|字幕)[。!！?？\s]*$"
)
JA_CHAR_RE = re.compile(r"[\u3040-\u30ff\u4e00-\u9fff]")
LATIN_ONLY_RE = re.compile(r"^[A-Za-z0-9\s.,!?'\"’\-_:;()♪~]+$")
PURE_MOAN_RE = re.compile(r"^[\sあぁうぅえぇおぉんっー〜…・、。,.!?！？♥♡♪♫]+$")
BREATH_RE = re.compile(
    r"^(?:はぁ+っ?|はっ|ふぅ+|あぁ+|んっ?|うっ|あっ|おっ|いっ|ふっ|はー+)"
    r"(?:[\s、。…・,!?！？]*(?:はぁ+っ?|はっ|ふぅ+|あぁ+|んっ?|うっ|あっ|おっ|いっ|ふっ|はー+))*$"
)
INTERNAL_LOOP_RE = re.compile(r"(.{3,15}?)\1{3,}")
SHORT_CHAR_LOOP_RE = re.compile(r"(.{1,2})\1{5,}")


def detect_profile(code: str) -> tuple[str, dict]:
    m = re.match(r"^([A-Z0-9]+?)-", (code or "").strip().upper())
    pref = m.group(1) if m else ""
    if pref in DRAMA_SOFT_PREFIXES:
        return "drama_soft", PROFILES["drama_soft"]
    if pref in TALK_AMATEUR_PREFIXES:
        return "talk_amateur", PROFILES["talk_amateur"]
    if pref in LOW_DIALOGUE_PREFIXES:
        return "low_dialogue", PROFILES["low_dialogue"]
    return "default", PROFILES["default"]


def clean_text(raw: str, dur: float = 0.0) -> str:
    text = re.sub(r"\s+", " ", str(raw or "")).strip()
    if not text:
        return ""
    text = HARD_SUB_RE.sub("", text).strip(" 、。…・")
    text = re.sub(r"^(?:[あうえんっー〜]{4,}|(?:はぁ|はっ){3,})\s*", "", text).strip()
    if not text:
        return ""
    if SOFT_HALLUCINATION_EXACT_RE.match(text):
        return ""
    if dur >= 30.0 or (dur >= 28.0 and len(text) < 25) or (dur >= 15.0 and len(text) < 12):
        return ""
    if not JA_CHAR_RE.search(text) and LATIN_ONLY_RE.match(text):
        return ""
    if PURE_MOAN_RE.match(text) or BREATH_RE.match(text):
        return ""
    if INTERNAL_LOOP_RE.search(text):
        return ""
    if SHORT_CHAR_LOOP_RE.search(text):
        cleaned = SHORT_CHAR_LOOP_RE.sub("", text).strip(" 、。…・")
        if len(cleaned) < 2:
            return ""
        text = cleaned
    return text


def filter_chunk_segments(
    raw_segs: list[dict],
    offset: float,
    chunk_sec: float,
    duration: float,
    prof: dict,
    *,
    relaxed: bool = False,
    prev_text: str = "",
    repeat_cnt: int = 0,
    last_st: float = -999.0,
) -> tuple[list[tuple[float, float, str]], str, int, float]:
    no_speech_max = 0.80 if relaxed else float(prof.get("no_speech_max", 0.65))
    log_prob_min = None if relaxed else float(prof.get("log_prob_min", -1.00))
    compression_max = float(prof.get("compression_max", 2.4))
    cutoff = offset + chunk_sec

    kept: list[tuple[float, float, str]] = []
    cur_prev = prev_text
    cur_rep = repeat_cnt
    cur_last_st = last_st

    for seg in raw_segs:
        seg_start = max(0.0, float(seg.get("start") or 0.0))
        seg_end = max(seg_start + 0.1, float(seg.get("end") or (seg_start + 1.0)))
        seg_dur = seg_end - seg_start
        text = clean_text(seg.get("text"), dur=seg_dur)
        if not text:
            continue
        no_speech = seg.get("no_speech_prob")
        if no_speech is not None and float(no_speech) > no_speech_max:
            continue
        avg_lp = seg.get("avg_logprob")
        if log_prob_min is not None and avg_lp is not None and float(avg_lp) < log_prob_min:
            continue
        comp = seg.get("compression_ratio")
        if comp is not None and float(comp) > compression_max:
            continue

        st = offset + seg_start
        en = offset + seg_end
        if offset > 0 and st < offset + 0.5:
            continue
        if offset + chunk_sec < duration and st >= cutoff:
            continue

        if text == cur_prev:
            if abs(st - cur_last_st) < 2.0:
                continue
            cur_rep += 1
            if cur_rep >= 2:
                continue
        else:
            cur_rep = 0
            cur_prev = text

        cur_last_st = st
        kept.append((st, max(en, st + 0.2), text))

    return kept, cur_prev, cur_rep, cur_last_st


class RateLimitRestError(RuntimeError):
    pass


def fmt_ts(sec: float) -> str:
    ms = int(round(max(0.0, sec) * 1000))
    h, ms = divmod(ms, 3600000)
    m, ms = divmod(ms, 60000)
    s, ms = divmod(ms, 1000)
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"


_OAUTH_CACHE = {"token": "", "expires_at": 0.0}
DRIVE_ROOT_ID = os.environ.get("DRIVE_ROOT_ID", "1BM7KFeV_FiPlGG8KyYK9fOPmYGXroFxi").strip() or "1BM7KFeV_FiPlGG8KyYK9fOPmYGXroFxi"
DEFAULT_MIN_BATCH = 10
DEFAULT_MAX_WAIT_HOURS = 12.0
RERUN_QUEUE_FILE = Path(__file__).with_name("rerun_clean_queue.json")
RERUN_DONE_DIR = OUT_DIR / "rerun_done"
MAX_RERUN_PER_RUN = int(os.environ.get("MAX_RERUN_PER_RUN", "120") or "120")


def get_drive_upload_token() -> str | None:
    raw = os.environ.get("GDRIVE_OAUTH_JSON", "").strip()
    if not raw:
        return None
    now = time.time()
    if _OAUTH_CACHE["token"] and now < _OAUTH_CACHE["expires_at"] - 60:
        return _OAUTH_CACHE["token"]
    info = json.loads(raw)
    r = requests.post(
        info.get("token_uri") or "https://oauth2.googleapis.com/token",
        data={
            "client_id": info["client_id"],
            "client_secret": info["client_secret"],
            "refresh_token": info["refresh_token"],
            "grant_type": "refresh_token",
        },
        timeout=30,
    )
    r.raise_for_status()
    data = r.json()
    _OAUTH_CACHE["token"] = data["access_token"]
    _OAUTH_CACHE["expires_at"] = now + float(data.get("expires_in") or 3600)
    return _OAUTH_CACHE["token"]


def get_drive_token() -> str:
    oauth_tok = get_drive_upload_token()
    if oauth_tok:
        return oauth_tok
    raw = os.environ.get("DRIVE_SERVICE_JSON", "").strip()
    if raw:
        info = json.loads(raw)
        creds = service_account.Credentials.from_service_account_info(
            info, scopes=["https://www.googleapis.com/auth/drive.readonly"]
        )
        creds.refresh(GoogleAuthRequest())
        return creds.token
    sys.exit("Missing GDRIVE_OAUTH_JSON and DRIVE_SERVICE_JSON secrets")


def upload_srt_to_drive(folder_id: str, srt_path: Path, overwrite: bool = False):
    for attempt in range(1, 6):
        try:
            token = get_drive_upload_token()
            if not token:
                print(f"  [DRIVE SKIP] Missing GDRIVE_OAUTH_JSON secret; skipped upload for {srt_path.name}", flush=True)
                return
            safe_name = srt_path.name.replace("\\", "\\\\").replace("'", "\\'")
            q_str = (
                f"'{folder_id}' in parents and trashed=false and name contains '.srt'"
                if overwrite
                else f"'{folder_id}' in parents and name='{safe_name}' and trashed=false"
            )
            check = requests.get(
                "https://www.googleapis.com/drive/v3/files",
                headers={"Authorization": f"Bearer {token}"},
                params={
                    "q": q_str,
                    "fields": "files(id,name,size)",
                    "supportsAllDrives": "true",
                    "includeItemsFromAllDrives": "true",
                    "pageSize": "20",
                },
                timeout=30,
            )
            check.raise_for_status()
            raw_files = check.json().get("files", [])
            if overwrite:
                exact = [x for x in raw_files if x.get("name") == srt_path.name]
                ja_srts = [x for x in raw_files if x.get("name", "").lower().endswith(".ja.srt")]
                any_srts = [x for x in raw_files if x.get("name", "").lower().endswith(".srt") and not x.get("name", "").lower().endswith(".lock")]
                all_same = exact or ja_srts or any_srts
            else:
                all_same = raw_files
            existing = [x for x in all_same if int(x.get("size") or 0) > 200]
            content = srt_path.read_bytes()

            if existing and not overwrite:
                print(f"  [DRIVE EXISTS] {srt_path.name} already in folder {folder_id} (id={existing[0]['id']})", flush=True)
                return

            if overwrite and all_same:
                target_id = (existing[0] if existing else all_same[0])["id"]
                up = requests.patch(
                    f"https://www.googleapis.com/upload/drive/v3/files/{target_id}",
                    headers={
                        "Authorization": f"Bearer {token}",
                        "Content-Type": "text/plain; charset=UTF-8",
                    },
                    params={"uploadType": "media", "supportsAllDrives": "true", "fields": "id,name"},
                    data=content,
                    timeout=60,
                )
                if up.status_code in (200, 201):
                    fid = up.json().get("id", target_id)
                    print(f"  [DRIVE OVERWRITE OK] Updated {srt_path.name} in folder {folder_id} (id={fid})", flush=True)
                    return
                if up.status_code == 429 or up.status_code >= 500 or (
                    up.status_code == 403 and ("rateLimit" in up.text or "Quota" in up.text)
                ):
                    print(f"  [DRIVE RETRY {attempt}] PATCH HTTP {up.status_code}: {up.text[:160]}", flush=True)
                    time.sleep(min(60, 8 * attempt))
                    continue
                print(f"  [DRIVE PATCH FALLBACK] HTTP {up.status_code}, falling back to new upload", flush=True)

            boundary = f"----tetth5srt{int(time.time() * 1000)}"
            meta = json.dumps({"name": srt_path.name, "parents": [folder_id]}).encode("utf-8")
            body = (
                f"--{boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n".encode("utf-8")
                + meta
                + f"\r\n--{boundary}\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n".encode("utf-8")
                + content
                + f"\r\n--{boundary}--\r\n".encode("utf-8")
            )
            up = requests.post(
                "https://www.googleapis.com/upload/drive/v3/files",
                headers={
                    "Authorization": f"Bearer {token}",
                    "Content-Type": f"multipart/related; boundary={boundary}",
                },
                params={"uploadType": "multipart", "supportsAllDrives": "true", "fields": "id,name"},
                data=body,
                timeout=60,
            )
            if up.status_code in (200, 201):
                fid = up.json().get("id", "")
                print(f"  [DRIVE OK] Uploaded {srt_path.name} -> folder {folder_id} (id={fid})", flush=True)
                return
            if up.status_code == 429 or up.status_code >= 500 or (
                up.status_code == 403 and ("rateLimit" in up.text or "Quota" in up.text)
            ):
                print(f"  [DRIVE RETRY {attempt}] HTTP {up.status_code}: {up.text[:160]}", flush=True)
                time.sleep(min(60, 8 * attempt))
                continue
            up.raise_for_status()
        except Exception as e:
            print(f"  [DRIVE ERR {attempt}] {srt_path.name}: {e}", flush=True)
            time.sleep(min(60, 8 * attempt))
    print(f"  [DRIVE FAIL] Could not upload {srt_path.name} to {folder_id} after retries", flush=True)


def load_groq_keys() -> list[str]:
    raw = "\n".join(
        os.environ.get(name, "")
        for name in ("GROQ_API_KEYS", "GROQ_API_KEYS_EXTRA", "GROQ_API_KEYS_2", "GROQ_API_KEYS_3")
    )
    return list(dict.fromkeys(re.findall(r"gsk_[A-Za-z0-9]+", raw)))


class GroqPool:
    def __init__(self, keys: list[str], fallback_model: str = ""):
        self.slots = [(k, m) for m in MODELS for k in keys]
        self.cooldown: dict[tuple[str, str], float] = {}
        self.idx = 0
        self.fallback_model = (fallback_model or "").strip()
        if self.fallback_model.lower() in ("none", "off", "false", "0"):
            self.fallback_model = ""
        self._local_model = None
        self._local_failed = False

    def _get_local_model(self):
        if self._local_model is None and not self._local_failed:
            try:
                from faster_whisper import WhisperModel

                threads = os.cpu_count() or 4
                print(
                    f"  [LOCAL INIT] Loading faster-whisper '{self.fallback_model}' (int8, cpu_threads={threads})...",
                    flush=True,
                )
                self._local_model = WhisperModel(
                    self.fallback_model,
                    device="cpu",
                    compute_type="int8",
                    cpu_threads=threads,
                )
            except Exception as e:
                self._local_failed = True
                print(f"  [LOCAL INIT FAIL] {e}", flush=True)
        return self._local_model

    def _transcribe_local(self, mp3_path: Path, prof: dict | None = None) -> list[dict] | None:
        if not self.fallback_model:
            return None
        model = self._get_local_model()
        if model is None:
            return None
        p = prof or PROFILES["default"]
        t0 = time.time()

        def _run(rescue: bool) -> list[dict]:
            kwargs = {
                "language": "ja",
                "beam_size": 1,
                "condition_on_previous_text": False,
                "repetition_penalty": 1.15,
                "no_repeat_ngram_size": 3,
                "compression_ratio_threshold": 2.0,
                "word_timestamps": True,
                "hallucination_silence_threshold": 1.5,
                "temperature": 0.0,
                "vad_filter": True,
            }
            if not rescue:
                kwargs.update(
                    vad_parameters={
                        "threshold": float(p.get("vad_threshold", 0.42)),
                        "min_silence_duration_ms": int(p.get("min_silence_ms", 600)),
                        "min_speech_duration_ms": 250,
                        "speech_pad_ms": int(p.get("speech_pad_ms", 250)),
                    },
                    no_speech_threshold=0.60,
                    log_prob_threshold=-0.80,
                )
            else:
                kwargs.update(
                    vad_parameters={
                        "threshold": float(p.get("rescue_vad_threshold", 0.28)),
                        "min_silence_duration_ms": 450,
                        "min_speech_duration_ms": 250,
                        "speech_pad_ms": 250,
                    },
                    no_speech_threshold=0.65,
                    log_prob_threshold=-1.00,
                )
            segments_iter, _ = model.transcribe(str(mp3_path), **kwargs)
            out_segs = []
            for s in segments_iter:
                st = max(0.0, float(s.start))
                en = max(st + 0.1, float(s.end))
                txt = clean_text(s.text, dur=en - st)
                if txt:
                    out_segs.append({
                        "start": st,
                        "end": en,
                        "text": txt,
                        "no_speech_prob": float(getattr(s, "no_speech_prob", 0.0) or 0.0),
                        "avg_logprob": float(getattr(s, "avg_logprob", 0.0) or 0.0),
                        "compression_ratio": float(getattr(s, "compression_ratio", 1.0) or 1.0),
                    })
            return out_segs

        segs = _run(rescue=False)
        try:
            dur_min = get_duration(mp3_path) / 60.0
        except Exception:
            dur_min = CHUNK_SEC / 60.0
        min_local = max(4, int(dur_min * float(p.get("min_cues_per_min", 1.0)) * 0.6))
        if dur_min >= 3.0 and len(segs) < min_local:
            print(
                f"    [LOCAL RESCUE VAD] {mp3_path.name}: {len(segs)} < {min_local} cues ({dur_min:.1f}m)",
                flush=True,
            )
            segs2 = _run(rescue=True)
            if len(segs2) > len(segs):
                segs = segs2
        print(
            f"    [LOCAL {self.fallback_model}] {mp3_path.name} -> {len(segs)} segs in {time.time()-t0:.1f}s",
            flush=True,
        )
        return segs

    def transcribe_chunk(self, mp3_path: Path, prof: dict | None = None) -> list[dict]:
        if not self.slots:
            local_segs = self._transcribe_local(mp3_path, prof=prof)
            if local_segs is not None:
                return local_segs
            raise RuntimeError("No GROQ_API_KEYS and no local faster-whisper fallback available")

        error_attempts = 0
        cooldown_waits = 0
        while error_attempts < 12 and cooldown_waits < 80:
            now = time.time()
            chosen = None
            for _ in range(len(self.slots)):
                slot = self.slots[self.idx % len(self.slots)]
                self.idx += 1
                if self.cooldown.get(slot, 0) <= now:
                    chosen = slot
                    break
            if chosen is None:
                wait = max(1.0, min(self.cooldown.values()) - now + 1.0)
                if wait > COOLDOWN_FALLBACK_SEC and self.fallback_model and not self._local_failed:
                    print(
                        f"    [FALLBACK] All Groq slots cooling down ({wait:.0f}s), using local '{self.fallback_model}'...",
                        flush=True,
                    )
                    local_segs = self._transcribe_local(mp3_path, prof=prof)
                    if local_segs is not None:
                        return local_segs
                if wait > MAX_GROQ_WAIT_SEC:
                    raise RateLimitRestError(
                        f"All Groq large-v3 slots in long cooldown ({wait:.0f}s > {MAX_GROQ_WAIT_SEC:.0f}s)"
                    )
                cooldown_waits += 1
                print(f"    [WAIT] All Groq slots cooling down, sleeping {wait:.0f}s...", flush=True)
                time.sleep(min(wait, 65.0))
                continue

            key, model = chosen
            try:
                with mp3_path.open("rb") as f:
                    resp = requests.post(
                        GROQ_URL,
                        headers={"Authorization": f"Bearer {key}"},
                        data={
                            "model": model,
                            "language": "ja",
                            "response_format": "verbose_json",
                            "temperature": "0",
                        },
                        files={"file": (mp3_path.name, f, "audio/mpeg")},
                        timeout=180,
                    )
                if resp.status_code == 200:
                    payload = resp.json()
                    return payload.get("segments") or []
                if resp.status_code == 429:
                    retry_after = float(resp.headers.get("retry-after") or 45)
                    self.cooldown[chosen] = time.time() + max(retry_after, 30.0)
                    print(f"    [429] {key[:8]}.. {model} -> cooldown {retry_after:.0f}s", flush=True)
                    continue
                if resp.status_code in (400, 401, 403):
                    self.cooldown[chosen] = time.time() + 3600
                    print(f"    [{resp.status_code}] {key[:8]}.. {model}: {resp.text[:120]}", flush=True)
                    continue
                error_attempts += 1
                print(f"    [HTTP {resp.status_code}] retry {error_attempts}: {resp.text[:120]}", flush=True)
                time.sleep(min(5 * error_attempts, 30))
            except Exception as e:
                error_attempts += 1
                print(f"    [ERR] retry {error_attempts}: {e}", flush=True)
                time.sleep(min(5 * error_attempts, 30))

        local_segs = self._transcribe_local(mp3_path, prof=prof)
        if local_segs is not None:
            return local_segs
        raise RuntimeError(f"Failed to transcribe chunk {mp3_path.name} after retries")


def find_audio_in_folder(token: str, folder_id: str) -> dict | None:
    resp = requests.get(
        "https://www.googleapis.com/drive/v3/files",
        headers={"Authorization": f"Bearer {token}"},
        params={
            "q": f"'{folder_id}' in parents and trashed=false",
            "fields": "files(id,name,mimeType,size)",
            "supportsAllDrives": "true",
            "includeItemsFromAllDrives": "true",
            "pageSize": "50",
        },
        timeout=30,
    )
    resp.raise_for_status()
    files = resp.json().get("files", [])
    mp3s = [f for f in files if f["name"].lower().endswith(".mp3")]
    if mp3s:
        return max(mp3s, key=lambda x: int(x.get("size") or 0))
    mp4s = [f for f in files if f["name"].lower().endswith((".mp4", ".mkv"))]
    if mp4s:
        return max(mp4s, key=lambda x: int(x.get("size") or 0))
    return None


def download_drive_file(token: str, file_id: str, dest: Path):
    with requests.get(
        f"https://www.googleapis.com/drive/v3/files/{file_id}",
        headers={"Authorization": f"Bearer {token}"},
        params={"alt": "media", "supportsAllDrives": "true"},
        stream=True,
        timeout=120,
    ) as r:
        r.raise_for_status()
        with dest.open("wb") as f:
            for chunk in r.iter_content(chunk_size=1024 * 1024):
                if chunk:
                    f.write(chunk)


def get_duration(path: Path) -> float:
    out = subprocess.check_output(
        [
            "ffprobe", "-v", "error", "-show_entries", "format=duration",
            "-of", "default=noprint_wrappers=1:nokey=1", str(path),
        ],
        text=True,
    ).strip()
    return float(out)


def drive_list_all(token: str, q: str, fields: str) -> list[dict]:
    out = []
    pt = None
    while True:
        params = {
            "q": q,
            "fields": f"nextPageToken, files({fields})",
            "supportsAllDrives": "true",
            "includeItemsFromAllDrives": "true",
            "pageSize": "1000",
        }
        if pt:
            params["pageToken"] = pt
        r = requests.get(
            "https://www.googleapis.com/drive/v3/files",
            headers={"Authorization": f"Bearer {token}"},
            params=params,
            timeout=30,
        )
        r.raise_for_status()
        d = r.json()
        out.extend(d.get("files", []))
        pt = d.get("nextPageToken")
        if not pt:
            break
    return out


def extract_movie_code(folder_name: str, mp3_name: str = "") -> str:
    for candidate in (folder_name, mp3_name):
        m = re.match(r"^([0-9A-Z]{2,10}-\d{2,6})\b", candidate.strip().upper())
        if m:
            return m.group(1)
    stem = Path(mp3_name or folder_name).stem.strip()
    stem = re.sub(r"-UC$", "", stem, flags=re.IGNORECASE)
    return (stem.split()[0] if stem else folder_name.strip().split()[0]).upper()


def has_other_active_github_run() -> bool:
    gh_token = os.environ.get("GITHUB_TOKEN", "").strip()
    gh_repo = os.environ.get("GITHUB_REPOSITORY", "").strip()
    gh_run_id = os.environ.get("GITHUB_RUN_ID", "").strip()
    if not (gh_token and gh_repo and gh_run_id):
        return False
    hdr = {"Authorization": f"Bearer {gh_token}", "Accept": "application/vnd.github+json"}
    for status in ("in_progress", "queued"):
        for wf_name in ("groq-transcribe-drive.yml", "rerun-clean-2-6.yml", "groq-transcribe-drive2.yml"):
            try:
                r = requests.get(
                    f"https://api.github.com/repos/{gh_repo}/actions/workflows/{wf_name}/runs",
                    headers=hdr,
                    params={"status": status, "per_page": 20},
                    timeout=15,
                )
                if r.status_code != 200:
                    continue
                for run in r.json().get("workflow_runs", []):
                    if str(run.get("id")) != gh_run_id:
                        print(f"[DISCOVER] Another run is active ({wf_name} {status}: id={run.get('id')}); skipping.", flush=True)
                        return True
            except Exception as e:
                print(f"[DISCOVER] Active run check warning ({wf_name}): {e}", flush=True)
    return False


def write_gh_outputs(outputs: dict[str, str]):
    out_path = os.environ.get("GITHUB_OUTPUT", "").strip()
    if not out_path:
        return
    with open(out_path, "a", encoding="utf-8") as f:
        for k, v in outputs.items():
            f.write(f"{k}={v}\n")


def run_discover(
    min_batch: int = DEFAULT_MIN_BATCH,
    max_wait_hours: float = DEFAULT_MAX_WAIT_HOURS,
    force: bool = False,
    dry_run: bool = False,
    only_codes_raw: str = "",
    out_targets_file: Path | None = None,
):
    if not dry_run and has_other_active_github_run():
        write_gh_outputs({"should_run": "false", "pending_count": "0", "reason": "other_run_active", "shard_matrix": "[0]", "shard_total": "1"})
        return

    token = get_drive_token()
    all_folders = drive_list_all(token, "mimeType = 'application/vnd.google-apps.folder' and trashed = false", "id, name, parents")
    by_parent: dict[str, list[dict]] = {}
    for f in all_folders:
        for p in (f.get("parents") or []):
            by_parent.setdefault(p, []).append(f)

    actress_folders = [f for f in by_parent.get(DRIVE_ROOT_ID, []) if f["name"].strip().lower() != "yosuga no sora"]
    movie_folders: dict[str, dict] = {}
    folder_ids_by_relpath: dict[str, list[str]] = {}
    for af in actress_folders:
        for mf in by_parent.get(af["id"], []):
            movie_folders[mf["id"]] = mf
            rel = f"{af['name']}/{mf['name']}".strip().lower()
            folder_ids_by_relpath.setdefault(rel, []).append(mf["id"])

    mp3s = [f for f in drive_list_all(token, "trashed = false and name contains '.mp3'", "id, name, parents, createdTime, modifiedTime, size") if f["name"].lower().endswith(".mp3")]
    srts = [f for f in drive_list_all(token, "trashed = false and name contains '.srt'", "id, name, parents, size, modifiedTime") if f["name"].lower().endswith(".srt") and not f["name"].lower().endswith(".lock") and int(f.get("size") or 0) > 200]
    srt_parents = {p for f in srts for p in (f.get("parents") or [])}
    latest_srt_dt_by_parent: dict[str, datetime] = {}
    for f in srts:
        mt_raw = f.get("modifiedTime") or ""
        try:
            mt_dt = datetime.fromisoformat(mt_raw.replace("Z", "+00:00"))
        except Exception:
            continue
        for p in (f.get("parents") or []):
            if p not in latest_srt_dt_by_parent or mt_dt > latest_srt_dt_by_parent[p]:
                latest_srt_dt_by_parent[p] = mt_dt

    mp3_by_parent: dict[str, list[dict]] = {}
    folder_ids_by_code: dict[str, list[str]] = {}
    for f in mp3s:
        for p in (f.get("parents") or []):
            if p in movie_folders:
                mp3_by_parent.setdefault(p, []).append(f)
    for fid, mf in movie_folders.items():
        if fid not in mp3_by_parent:
            continue
        best_mp3 = max(mp3_by_parent[fid], key=lambda x: int(x.get("size") or 0))
        c = extract_movie_code(mf["name"], best_mp3["name"])
        folder_ids_by_code.setdefault(c.upper(), []).append(fid)

    only = {c.strip().upper() for c in re.split(r"[\s,]+", only_codes_raw) if c.strip()} if only_codes_raw else set()

    rerun_only = os.environ.get("RERUN_ONLY", "").strip().lower() in ("1", "true", "yes")
    pending_by_code: dict[str, dict] = {}
    synced_existing = 0
    for fid, mf in ([] if rerun_only else movie_folders.items()):
        if fid not in mp3_by_parent or fid in srt_parents:
            continue
        best_mp3 = max(mp3_by_parent[fid], key=lambda x: int(x.get("size") or 0))
        code = extract_movie_code(mf["name"], best_mp3["name"])
        if only and code.upper() not in only:
            continue

        local_srt = OUT_DIR / f"{code}.ja.srt"
        if local_srt.exists() and local_srt.stat().st_size > 200:
            if dry_run:
                print(f"[DISCOVER DRY-RUN] Would upload existing {local_srt.name} -> {mf['name']} ({fid})", flush=True)
            else:
                upload_srt_to_drive(fid, local_srt)
            synced_existing += 1
            continue

        ts_raw = best_mp3.get("createdTime") or best_mp3.get("modifiedTime") or ""
        try:
            mp3_dt = datetime.fromisoformat(ts_raw.replace("Z", "+00:00"))
        except Exception:
            mp3_dt = datetime.now(timezone.utc)

        entry = pending_by_code.setdefault(code, {"code": code, "folder_ids": [], "folder_names": [], "oldest_ts": mp3_dt, "overwrite": False})
        if fid not in entry["folder_ids"]:
            entry["folder_ids"].append(fid)
            entry["folder_names"].append(mf["name"])
        if mp3_dt < entry["oldest_ts"]:
            entry["oldest_ts"] = mp3_dt

    pending_list = sorted(pending_by_code.values(), key=lambda x: x["oldest_ts"])
    missing_count = len(pending_list)

    # Priority 2: Append dirty SRT rerun queue (Rerun 02..06) if present
    rerun_added = 0
    rerun_remaining_total = 0
    skip_rerun_queue = os.environ.get("SKIP_RERUN_QUEUE", "").strip().lower() in ("1", "true", "yes")
    if not skip_rerun_queue and RERUN_QUEUE_FILE.exists():
        rq = json.loads(RERUN_QUEUE_FILE.read_text(encoding="utf-8"))
        cutoff_raw = rq.get("created_utc") or "2026-12-26T06:01:00Z"
        cutoff_dt = datetime.fromisoformat(cutoff_raw.replace("Z", "+00:00"))
        seen_codes = {x["code"].upper() for x in pending_list}
        for item in rq.get("items", []):
            code = str(item.get("code") or "").strip().upper()
            if not code or code in seen_codes:
                continue
            if only and code not in only:
                continue
            if (RERUN_DONE_DIR / f"{code}.ok").exists():
                continue
            rel = str(item.get("folder") or "").strip().lower()
            fids = [fid for fid in folder_ids_by_relpath.get(rel, []) if fid in mp3_by_parent]
            if not fids:
                fids = [fid for fid in folder_ids_by_code.get(code, []) if fid in mp3_by_parent]
            if not fids:
                continue
            # Skip if Drive already has an updated SRT >= cutoff (e.g. fixed by Colab)
            need_fids = [fid for fid in fids if latest_srt_dt_by_parent.get(fid, datetime.min.replace(tzinfo=timezone.utc)) < cutoff_dt]
            if not need_fids:
                continue
            rerun_remaining_total += 1
            if not only and rerun_added >= MAX_RERUN_PER_RUN:
                continue
            seen_codes.add(code)
            pending_list.append({
                "code": code,
                "folder_ids": need_fids,
                "folder_names": [movie_folders[fid]["name"] for fid in need_fids],
                "oldest_ts": cutoff_dt,
                "overwrite": True,
            })
            rerun_added += 1

    count = len(pending_list)
    now_utc = datetime.now(timezone.utc)
    oldest_age_hours = ((now_utc - pending_list[0]["oldest_ts"]).total_seconds() / 3600.0) if count else 0.0

    if count == 0:
        should_run = False
        reason = "no_pending_mp3"
    elif force or only:
        should_run = True
        reason = f"manual_trigger ({missing_count} new + {rerun_added}/{rerun_remaining_total} rerun)"
    elif rerun_added > 0:
        should_run = True
        reason = f"rerun_clean_queue ({missing_count} new + {rerun_added}/{rerun_remaining_total} rerun)"
    elif count >= min_batch:
        should_run = True
        reason = f"batch_reached ({count} >= {min_batch})"
    elif oldest_age_hours >= max_wait_hours:
        should_run = True
        reason = f"wait_timeout_flush ({oldest_age_hours:.1f}h >= {max_wait_hours}h, {count} pending)"
    else:
        should_run = False
        reason = f"waiting ({count}/{min_batch} pending, oldest {oldest_age_hours:.1f}h/{max_wait_hours}h)"

    max_shards = max(1, min(20, int(os.environ.get("MAX_SHARDS", "2") or "2")))
    shard_total = min(max_shards, max(2, (count + 4) // 5)) if count >= 4 else 1
    shard_matrix = json.dumps(list(range(shard_total)))

    print(
        f"[DISCOVER] movie_folders={len(movie_folders)} | synced_existing={synced_existing} | "
        f"new_missing={missing_count} | rerun_batch={rerun_added}/{rerun_remaining_total} | "
        f"total_pending={count} | oldest_age={oldest_age_hours:.1f}h | should_run={should_run} | reason={reason}",
        flush=True,
    )
    if count:
        print("[DISCOVER] pending_codes=" + ",".join(x["code"] for x in pending_list[:30]) + ("..." if count > 30 else ""), flush=True)

    if out_targets_file and should_run:
        serializable = [
            {
                "code": x["code"],
                "folder_ids": x["folder_ids"],
                "oldest_mp3": x["oldest_ts"].isoformat(),
                "overwrite": bool(x.get("overwrite", False)),
            }
            for x in pending_list
        ]
        out_targets_file.parent.mkdir(parents=True, exist_ok=True)
        out_targets_file.write_text(json.dumps(serializable, indent=2), encoding="utf-8")

    write_gh_outputs({
        "should_run": "true" if should_run else "false",
        "pending_count": str(count),
        "reason": reason,
        "shard_matrix": shard_matrix,
        "shard_total": str(shard_total),
    })


def transcribe_movie(pool: GroqPool, code: str, folder_ids: list[str] | str, overwrite: bool = False):
    if isinstance(folder_ids, str):
        folder_ids = [folder_ids]
    out_srt = OUT_DIR / f"{code}.ja.srt"
    done_marker = RERUN_DONE_DIR / f"{code}.ok"
    if overwrite:
        if done_marker.exists():
            print(f"[SKIP RERUN] {code} already cleaned ({done_marker.name})", flush=True)
            return False
    elif out_srt.exists() and out_srt.stat().st_size > 200:
        print(f"[SKIP] {code} already exists ({out_srt.stat().st_size} B)", flush=True)
        for fid in folder_ids:
            upload_srt_to_drive(fid, out_srt)
        return False

    token = get_drive_token()
    media = find_audio_in_folder(token, folder_ids[0])
    if not media:
        print(f"[WARN] {code} ({folder_ids[0]}): no .mp3/.mp4 found", flush=True)
        return False

    prof_name, prof = detect_profile(code)
    t0 = time.time()
    print(
        f"[START] {code} [profile={prof_name}] -> Drive file: {media['name']} ({int(media.get('size') or 0)/1048576:.1f} MB)",
        flush=True,
    )
    with tempfile.TemporaryDirectory() as tmp:
        tmp_dir = Path(tmp)
        raw_path = tmp_dir / media["name"]
        download_drive_file(token, media["id"], raw_path)

        duration = get_duration(raw_path)
        print(f"  Duration: {duration/60:.1f} min | af={prof['af']}", flush=True)

        def _extract_chunk(dest: Path, start_sec: float, length_sec: float, af_filter: str):
            subprocess.run(
                [
                    "ffmpeg", "-y", "-nostdin", "-loglevel", "error",
                    "-ss", f"{start_sec:.3f}", "-t", f"{length_sec:.3f}",
                    "-i", str(raw_path),
                    "-vn", "-af", af_filter, "-ac", "1", "-ar", "16000", "-b:a", "48k",
                    str(dest),
                ],
                check=True,
            )

        all_segs: list[tuple[float, float, str]] = []
        prev_text = ""
        repeat_cnt = 0
        last_st = -999.0
        boost_retries = 0
        offset = 0.0
        chunk_idx = 0
        while offset < duration:
            chunk_idx += 1
            chunk_len = min(CHUNK_SEC + OVERLAP_SEC, duration - offset)
            chunk_mp3 = tmp_dir / f"chunk_{chunk_idx:03d}.mp3"
            _extract_chunk(chunk_mp3, offset, chunk_len, prof["af"])
            segs = pool.transcribe_chunk(chunk_mp3, prof=prof)

            kept, n_prev, n_rep, n_last = filter_chunk_segments(
                segs, offset, CHUNK_SEC, duration, prof,
                relaxed=False, prev_text=prev_text, repeat_cnt=repeat_cnt, last_st=last_st,
            )

            chunk_min = chunk_len / 60.0
            chunk_target = max(4, int(chunk_min * float(prof["min_cues_per_min"]) * 0.6))
            note = ""
            if chunk_min >= 3.0 and len(kept) < chunk_target and len(segs) > len(kept):
                kept_r, nr_prev, nr_rep, nr_last = filter_chunk_segments(
                    segs, offset, CHUNK_SEC, duration, prof,
                    relaxed=True, prev_text=prev_text, repeat_cnt=repeat_cnt, last_st=last_st,
                )
                if len(kept_r) > len(kept):
                    kept, n_prev, n_rep, n_last = kept_r, nr_prev, nr_rep, nr_last
                    note = " [relaxed]"

            if chunk_len >= 300.0 and len(kept) <= 2 and boost_retries < 2:
                boost_retries += 1
                boost_mp3 = tmp_dir / f"chunk_{chunk_idx:03d}_boost.mp3"
                _extract_chunk(boost_mp3, offset, chunk_len, BOOST_FALLBACK_AF)
                segs_b = pool.transcribe_chunk(boost_mp3, prof=prof)
                kept_b, nb_prev, nb_rep, nb_last = filter_chunk_segments(
                    segs_b, offset, CHUNK_SEC, duration, prof,
                    relaxed=True, prev_text=prev_text, repeat_cnt=repeat_cnt, last_st=last_st,
                )
                if len(kept_b) > len(kept):
                    kept, n_prev, n_rep, n_last = kept_b, nb_prev, nb_rep, nb_last
                    note = f" [boost-retry:{len(segs_b)}->{len(kept)}]"
                else:
                    note = f"{note} [boost-no-gain]"

            all_segs.extend(kept)
            prev_text, repeat_cnt, last_st = n_prev, n_rep, n_last
            print(
                f"  Chunk {chunk_idx}: {offset/60:.1f}-{(offset+chunk_len)/60:.1f}m -> raw={len(segs)} kept={len(kept)}{note}",
                flush=True,
            )
            offset += CHUNK_SEC

        old_clean_cues = 0
        if overwrite and folder_ids:
            try:
                chk_tok = get_drive_token()
                chk_r = requests.get(
                    "https://www.googleapis.com/drive/v3/files",
                    headers={"Authorization": f"Bearer {chk_tok}"},
                    params={
                        "q": f"'{folder_ids[0]}' in parents and trashed=false and name contains '.srt'",
                        "fields": "files(id,name,size)",
                        "supportsAllDrives": "true",
                        "includeItemsFromAllDrives": "true",
                        "pageSize": "10",
                    },
                    timeout=20,
                )
                cand_srts = [
                    x for x in chk_r.json().get("files", [])
                    if x.get("name", "").lower().endswith(".srt")
                    and not x.get("name", "").lower().endswith(".lock")
                    and int(x.get("size") or 0) > 200
                ]
                if cand_srts:
                    best_old = max(cand_srts, key=lambda x: int(x.get("size") or 0))
                    dl_old = requests.get(
                        f"https://www.googleapis.com/drive/v3/files/{best_old['id']}?alt=media",
                        headers={"Authorization": f"Bearer {chk_tok}"},
                        timeout=30,
                    )
                    if dl_old.status_code == 200:
                        ts_re = re.compile(r"(\d{2}):(\d{2}):(\d{2}),(\d{3})\s*-->\s*(\d{2}):(\d{2}):(\d{2}),(\d{3})")
                        prev_old = ""
                        for blk in re.split(r"\r?\n\r?\n+", dl_old.content.decode("utf-8-sig", errors="ignore").strip()):
                            ls = blk.splitlines()
                            if len(ls) >= 3 and "-->" in ls[1]:
                                m_ts = ts_re.search(ls[1])
                                b_dur = (
                                    (int(m_ts.group(5))*3600 + int(m_ts.group(6))*60 + int(m_ts.group(7)) + int(m_ts.group(8))/1000.0)
                                    - (int(m_ts.group(1))*3600 + int(m_ts.group(2))*60 + int(m_ts.group(3)) + int(m_ts.group(4))/1000.0)
                                ) if m_ts else 2.0
                                c_txt = clean_text(" ".join(s.strip() for s in ls[2:]), dur=b_dur)
                                if c_txt and c_txt != prev_old:
                                    old_clean_cues += 1
                                    prev_old = c_txt
            except Exception as ge:
                print(f"  [GUARD WARN] {code}: could not inspect old SRT ({ge})", flush=True)

        # Only block genuine catastrophic drops (<40 cues AND <25% of old_clean); old files with Wikipedia hallucinations inflate old_clean
        guard_min = min(40, max(12, int(old_clean_cues * 0.25))) if (overwrite and old_clean_cues >= 30) else 5
        if len(all_segs) < guard_min:
            print(
                f"[GUARD SKIP] {code} [profile={prof_name}]: got {len(all_segs)} cues < guard_min={guard_min} (old_clean={old_clean_cues}) -> keeping existing Drive SRT & marking skipped!",
                flush=True,
            )
            if overwrite:
                RERUN_DONE_DIR.mkdir(parents=True, exist_ok=True)
                done_marker.write_text("GUARD_SKIP\n", encoding="utf-8")
                nd_raw = os.environ.get("NEW_SRTS_DIR", "").strip()
                if nd_raw:
                    rd = Path(nd_raw) / "rerun_done"
                    rd.mkdir(parents=True, exist_ok=True)
                    (rd / f"{code}.ok").write_text("GUARD_SKIP\n", encoding="utf-8")
            return False

        OUT_DIR.mkdir(parents=True, exist_ok=True)
        lines = []
        for i, (st, en, text) in enumerate(all_segs, 1):
            lines.append(f"{i}\n{fmt_ts(st)} --> {fmt_ts(en)}\n{text}\n")
        out_srt.write_text("\n".join(lines), encoding="utf-8")
        if overwrite:
            RERUN_DONE_DIR.mkdir(parents=True, exist_ok=True)
            done_marker.write_text(datetime.now(timezone.utc).isoformat() + "\n", encoding="utf-8")
        new_srts_dir = os.environ.get("NEW_SRTS_DIR", "").strip()
        if new_srts_dir:
            nd = Path(new_srts_dir)
            nd.mkdir(parents=True, exist_ok=True)
            (nd / out_srt.name).write_text(out_srt.read_text(encoding="utf-8"), encoding="utf-8")
            if overwrite:
                rd = nd / "rerun_done"
                rd.mkdir(parents=True, exist_ok=True)
                (rd / f"{code}.ok").write_text(datetime.now(timezone.utc).isoformat() + "\n", encoding="utf-8")
        cues_per_min = len(all_segs) / max(duration / 60.0, 0.1)
        span_min = all_segs[-1][1] / 60.0 if all_segs else 0.0
        tag = "OVERWRITE" if overwrite else "DONE"
        print(
            f"[{tag}] {code} [profile={prof_name}] -> {out_srt} ({len(all_segs)} cues | {cues_per_min:.1f} cues/m | span={span_min:.1f}m) in {time.time()-t0:.1f}s",
            flush=True,
        )
        for fid in folder_ids:
            upload_srt_to_drive(fid, out_srt, overwrite=overwrite)
        return True


def main():
    parser = argparse.ArgumentParser(description="Transcribe Drive MP3s to JA SRT via Groq Whisper")
    parser.add_argument("--discover", action="store_true", help="Scan Drive root for MP3s without SRT")
    parser.add_argument("--dry-run", action="store_true", help="Do not upload/modify Drive during discover")
    parser.add_argument("--force", action="store_true", help="Ignore MIN_BATCH / MAX_WAIT_HOURS gate")
    parser.add_argument("--min-batch", type=int, default=int(os.environ.get("MIN_BATCH", DEFAULT_MIN_BATCH)))
    parser.add_argument("--max-wait-hours", type=float, default=float(os.environ.get("MAX_WAIT_HOURS", DEFAULT_MAX_WAIT_HOURS)))
    parser.add_argument("--targets-file", type=Path, default=Path(os.environ["TARGETS_FILE"]) if os.environ.get("TARGETS_FILE") else None)
    args = parser.parse_args()

    only_raw = os.environ.get("ONLY_CODES", "").strip()
    if args.discover:
        run_discover(
            min_batch=args.min_batch,
            max_wait_hours=args.max_wait_hours,
            force=args.force,
            dry_run=args.dry_run,
            only_codes_raw=only_raw,
            out_targets_file=args.targets_file,
        )
        return

    only = {c.strip().upper() for c in re.split(r"[\s,]+", only_raw) if c.strip()} if only_raw else set()
    if args.targets_file and args.targets_file.exists():
        raw_targets = json.loads(args.targets_file.read_text(encoding="utf-8"))
        filtered = [
            (x["code"], x["folder_ids"], bool(x.get("overwrite", False)))
            for x in raw_targets
            if not only or x["code"].upper() in only
        ]
    else:
        filtered = [(c, [fid], False) for c, fid in DEFAULT_TARGETS if not only or c.upper() in only]

    pending = [
        (c, fids, ov) for c, fids, ov in filtered
        if (ov and not (RERUN_DONE_DIR / f"{c}.ok").exists())
        or (not ov and not ((OUT_DIR / f"{c}.ja.srt").exists() and (OUT_DIR / f"{c}.ja.srt").stat().st_size > 200))
    ]

    shard_index = int(os.environ.get("SHARD_INDEX", "0") or "0")
    shard_total = max(1, int(os.environ.get("SHARD_TOTAL", "1") or "1"))
    targets = [t for i, t in enumerate(pending) if i % shard_total == shard_index]

    if not targets:
        print(f"Pending total: {len(pending)} | Shard {shard_index+1}/{shard_total}: 0 movies to process.", flush=True)
        return

    keys = load_groq_keys()
    fallback_model = os.environ.get("LOCAL_WHISPER_MODEL", "none").strip()
    print(
        f"Loaded {len(keys)} Groq keys | Models={','.join(MODELS)} | Fallback={fallback_model or 'disabled'} | Pending total: {len(pending)} | "
        f"Shard {shard_index+1}/{shard_total}: {len(targets)} movies",
        flush=True,
    )
    pool = GroqPool(keys, fallback_model=fallback_model)

    done_count = 0
    run_started = time.time()
    max_run_sec = 320 * 60  # Exit cleanly before GitHub's 350m job timeout
    for code, fids, ov in targets:
        if time.time() - run_started > max_run_sec:
            print(f"[TIME_GUARD] Reached {max_run_sec//60}m, stopping gracefully to commit progress.", flush=True)
            break
        try:
            if transcribe_movie(pool, code, fids, overwrite=ov):
                done_count += 1
        except RateLimitRestError as e:
            print(f"[RATE_LIMIT_REST] {code}: {e}; stopping shard cleanly to rest before retrying.", flush=True)
            break
        except Exception as e:
            print(f"[FAIL] {code}: {e}", flush=True)

    print(f"\nFINISHED: newly transcribed {done_count}/{len(targets)} movies.", flush=True)


if __name__ == "__main__":
    main()
