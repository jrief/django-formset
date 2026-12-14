import enum


class State(enum.IntEnum):
    UNSET = 0  # the user has not yet entered any value into this translation field
    FUZZY = 1  # the canonical value has changed since this translation was last accepted
    AUTO = 2  # the current value was auto-translated from the canonical value
    ACCEPTED = 3  # the user accepted this translation
    SET = 4  # the user has set a value for this translation field manually
    CANONICAL = 5  # the entry contains the current canonical value -- unique across all translation entries
