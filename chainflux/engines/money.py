"""Indian-system rupee formatting for text the engines write."""


def rupees(value: float) -> str:
    sign = "-" if value < 0 else ""
    size = abs(value)
    if size >= 1e7:
        return f"{sign}₹{size / 1e7:.2f} Cr"
    if size >= 1e5:
        return f"{sign}₹{size / 1e5:.1f} L"
    return f"{sign}₹{size:,.0f}"
