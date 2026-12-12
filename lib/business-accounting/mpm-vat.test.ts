import { expect,it } from "vitest";
import { companyMpmAmounts } from "./mpm-vat";
it("does not invent VAT when the property calculation has none",()=>{expect(companyMpmAmounts({management:6000,managementVat:0})).toEqual({gross:600000,net:600000,vat:0});});
it("does not add contract VAT a second time and preserves cents",()=>{const r=companyMpmAmounts({management:100,managementVat:22});expect(r).toEqual({gross:12200,net:10000,vat:2200});expect(r.net+r.vat).toBe(r.gross);});
it("keeps the configured VAT amount without enforcing an assumed rate",()=>{
  expect(companyMpmAmounts({management:150.01,managementVat:11.03})).toEqual({gross:16104,net:15001,vat:1103});
});
