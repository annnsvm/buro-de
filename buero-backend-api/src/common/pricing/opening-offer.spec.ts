import { openingOffer, priceToCharge } from "./opening-offer";

/**
 * Перекреслена ціна - це обіцянка, за яку магазин відповідає. Тому тут перевіряється не
 * стільки арифметика, скільки випадки, у яких знижки немає: кожен із них мусить тихо
 * повернути звичайну ціну, а не намалювати знижку з нічого.
 */
describe("opening offer", () => {
  const course = { price: 69, openingPrice: 49, openingSeats: 50 };

  it("діє, поки місця є, і зникає, коли вони скінчилися", () => {
    expect(openingOffer(course, 27)).toEqual({
      price: 49,
      fullPrice: 69,
      seats: 50,
      seatsLeft: 23,
    });
    expect(openingOffer(course, 49)?.seatsLeft).toBe(1);
    expect(openingOffer(course, 50)).toBeNull();
    expect(openingOffer(course, 51)).toBeNull();
  });

  it("каса бере рівно те число, яке показала картка", () => {
    expect(priceToCharge(course, 27)).toBe(49);
    expect(priceToCharge(course, 50)).toBe(69);
  });

  it("не вигадує знижку там, де її немає", () => {
    expect(openingOffer({ price: 69, openingPrice: null, openingSeats: 50 }, 0)).toBeNull();
    expect(openingOffer({ price: 69, openingPrice: 49, openingSeats: null }, 0)).toBeNull();
    expect(openingOffer({ price: 69, openingPrice: 49, openingSeats: 0 }, 0)).toBeNull();
    /** Ціна відкриття, не нижча за звичайну, - не знижка, хоч би як її назвали. */
    expect(openingOffer({ price: 69, openingPrice: 69, openingSeats: 50 }, 0)).toBeNull();
    expect(openingOffer({ price: 69, openingPrice: 80, openingSeats: 50 }, 0)).toBeNull();
    /** Курс без ціни нема з чим порівнювати. */
    expect(openingOffer({ price: null, openingPrice: 49, openingSeats: 50 }, 0)).toBeNull();
  });

  it("читає Decimal із Prisma так само, як число", () => {
    const decimal = (value: string) => ({ toString: () => value });

    expect(
      openingOffer(
        { price: decimal("69.00"), openingPrice: decimal("49.00"), openingSeats: 50 },
        0,
      ),
    ).toEqual({ price: 49, fullPrice: 69, seats: 50, seatsLeft: 50 });
  });
});
