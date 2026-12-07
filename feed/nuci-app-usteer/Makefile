# SPDX-License-Identifier: Apache-2.0
include $(TOPDIR)/rules.mk

NUCI_APP_ID:=usteer
NUCI_APP_TITLE:=NuCI app: Usteer Wi-Fi Band Steering & Roaming
NUCI_APP_DEPENDS:=+usteer
PKG_VERSION:=0.6.0
PKG_RELEASE:=1

include ../nuci-app.mk

$(eval $(call BuildPackage,$(PKG_NAME)))
