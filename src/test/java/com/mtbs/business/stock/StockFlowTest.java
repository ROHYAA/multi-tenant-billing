package com.mtbs.business.stock;

import com.mtbs.app.MultiTenantBillingSystemApplication;
import com.mtbs.business.customer.entity.Customer;
import com.mtbs.business.customer.repository.CustomerRepository;
import com.mtbs.business.invoice.dto.AddBillItemRequest;
import com.mtbs.business.invoice.dto.CreateBillRequest;
import com.mtbs.business.invoice.service.BillService;
import com.mtbs.business.product.service.ProductService;
import com.mtbs.business.stock.dto.StockReceiptRequest;
import com.mtbs.business.stock.dto.StockReceiptRequest.Item;
import com.mtbs.business.stock.dto.StockReceiptRequest.NewProduct;
import com.mtbs.business.stock.dto.StockReceiptRequest.Unit;
import com.mtbs.business.stock.dto.StockReceiptRequest.Variant;
import com.mtbs.business.stock.service.StockReceiptService;
import com.mtbs.business.stock.service.StockService;
import com.mtbs.shared.exception.ResourceException;
import com.mtbs.shared.multitenancy.TenantContext;
import com.mtbs.support.TestSchemaHelper;
import com.mtbs.tenant.attachment.enums.AttachmentPurpose;
import com.mtbs.tenant.attachment.service.AttachmentService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.ActiveProfiles;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest(classes = MultiTenantBillingSystemApplication.class)
@ActiveProfiles("test")
class StockFlowTest {

    @Autowired private StockReceiptService receiptService;
    @Autowired private StockService stockService;
    @Autowired private ProductService productService;
    @Autowired private BillService billService;
    @Autowired private CustomerRepository customerRepository;
    @Autowired private AttachmentService attachmentService;
    @Autowired private TestSchemaHelper testSchemaHelper;

    private String schema;
    private Long customerId;

    @BeforeEach
    void setUp() {
        schema = testSchemaHelper.createFreshSchema();
        customerId = customerRepository.save(Customer.builder()
                .name("Stock Customer").email("stock@example.com").phone("+91-9000000002").build()).getId();
    }

    @AfterEach
    void tearDown() {
        TenantContext.clear();
        testSchemaHelper.dropSchema(schema);
    }

    @Test
    void quantityStockFallsOnSaleAndReturnsOnVoid() {
        StockReceiptRequest request = receipt("Cable", "QUANTITY", "10", null);
        receiptService.create(request);
        receiptService.create(request); // a retry must not add stock again

        Long productId = productService.listActiveForInvoice().get(0).getId();
        assertQuantity("10", productId);

        Long billId = bill(productId, null, "3");
        assertQuantity("10", productId);
        billService.finalize(billId);
        assertQuantity("7", productId);
        billService.voidInvoice(billId);
        assertQuantity("10", productId);

        Long tooMany = bill(productId, null, "11");
        assertThrows(ResourceException.class, () -> billService.finalize(tooMany));
        assertQuantity("10", productId);
        assertEquals(3, stockService.detail(productId).movements().size());
    }

    @Test
    void imeiUnitIsSoldOnceAndCannotBeReceivedTwice() {
        Unit phone = new Unit("356938035643809", null, null);
        receiptService.create(receipt("Phone", "SERIALIZED", "1", List.of(phone)));
        assertThrows(ResourceException.class,
                () -> receiptService.create(receipt("Phone 2", "SERIALIZED", "1", List.of(phone))));

        Long productId = productService.listActiveForInvoice().stream()
                .filter(p -> p.getName().equals("Phone")).findFirst().orElseThrow().getId();
        Long unitId = stockService.availableUnits(productId).get(0).id();
        assertThrows(ResourceException.class, () -> bill(productId, null, "1"));

        Long first = bill(productId, unitId, "1");
        Long second = bill(productId, unitId, "1");
        billService.finalize(first);
        assertThrows(ResourceException.class, () -> billService.finalize(second));
        assertTrue(stockService.availableUnits(productId).isEmpty());
        assertTrue(billService.getById(first).getItems().get(0).getDescription().contains("IMEI 356938035643809"));

        billService.voidInvoice(first);
        assertEquals(1, stockService.availableUnits(productId).size());
    }

    @Test
    void uploadedFileIsReadBackFromTheDatabase() {
        byte[] png = {(byte) 0x89, 'P', 'N', 'G', 13, 10, 26, 10};
        Long id = attachmentService.upload(AttachmentPurpose.LOGO,
                new MockMultipartFile("file", "logo.png", "image/png", png)).getId();
        assertArrayEquals(png, attachmentService.getFileBytes(id));
    }

    private StockReceiptRequest receipt(String name, String mode, String quantity, List<Unit> units) {
        return new StockReceiptRequest(UUID.randomUUID().toString(), "Supplier", null, LocalDate.now(), List.of(
                new Item(null, new NewProduct(name, null, new BigDecimal("100"), BigDecimal.ZERO, null, null), null,
                        new Variant(mode, null, null, null, null, null),
                        new BigDecimal(quantity), new BigDecimal("60"), units)));
    }

    private Long bill(Long productId, Long unitId, String quantity) {
        Long billId = billService.create(CreateBillRequest.builder().customerId(customerId).build()).getId();
        billService.addLineItem(billId, AddBillItemRequest.builder()
                .productId(productId).inventoryUnitId(unitId).quantity(new BigDecimal(quantity)).build());
        return billId;
    }

    private void assertQuantity(String expected, Long productId) {
        assertEquals(0, new BigDecimal(expected).compareTo(stockService.detail(productId).onHand()));
    }
}
