from formset.richtext import extract_text_from_content


def count_text_length(value):
    """
    Count the number of characters in a richtext content.
    """
    return sum(len(item['text']) for item in extract_text_from_content(value))
